// A contract-faithful external Desktop for browser tests. The browser uses sealed chat RPC;
// this fixture owns history, model requests and run lifetime, including detached observers.
import { parseTaskView } from '../../src/shared/agent/task-view'
import { GatewayClient } from '../../src/shared/gateway/client'
import { fetchTransport } from '../../src/shared/gateway/fetch-transport'
import { generateImage } from './image-client'
import { SettingsClient } from '../../src/shared/gateway/settings'
import { requestOptions } from '../../src/shared/gateway/text-settings'
import { storedHistory } from './desktop-chat-history'
import { parseChatStart, MAX_HISTORY_TURNS, MAX_TURN_CHARS } from '../../src/shared/bridge/chat'
import type { ChatRequest, ChatRead, ChatStart } from '../../src/shared/bridge/chat'
import type { DesktopConversation } from '../../src/shared/desktop/link'
import type { StubLink } from '../../integration-tests/fixtures/desktop/stub-link'
import type { ChatEvent } from '../../src/shared/messaging/port'
import type { ScriptedWebTask } from './desktop-web-task'

interface Run {
  input: ChatStart
  conversation: DesktopConversation
  events: unknown[]
  controller: AbortController
  done: boolean
}

export function createDesktopChat(options: {
  demo: StubLink
  url: string
  webTask: ScriptedWebTask
  requests?: ChatStart[]
}) {
  const runs = new Map<string, Run>()
  const client = new GatewayClient(fetchTransport, options.url)
  const snapshot = (run: Run, cursor = 0): ChatRead => ({
    runId: run.input.runId,
    conversationId: run.input.conversationId,
    ...(cursor === 0
      ? {
          prompt: run.input.prompt,
          tabId: run.input.tabId,
          history: run.conversation.turns
            .slice(-MAX_HISTORY_TURNS)
            .map(({ role, content }) => ({ role, content: content.slice(0, MAX_TURN_CHARS) }))
        }
      : {}),
    cursor: run.events.length,
    events: run.events.slice(cursor),
    done: run.done
  })
  async function execute(run: Run) {
    let content = ''
    let terminal: ChatEvent = { type: 'done' }
    let imageDataUrl: string | undefined
    const emit = (event: ChatEvent) => {
      if (!run.controller.signal.aborted) run.events.push(event)
    }
    try {
      emit({
        type: 'accepted',
        usedPageText: Boolean(run.input.pageText),
        usedImage: Boolean(run.input.imageDataUrl)
      })
      if (run.input.mode === 'image') {
        const result = await generateImage(fetchTransport, options.url, run.input.prompt)
        if (!result.ok) throw new Error(result.error.message)
        imageDataUrl = result.value
        emit({ type: 'image', dataUrl: imageDataUrl })
      } else if (
        run.input.mode === 'agent' &&
        /boots|shop/.test(run.input.prompt) &&
        run.input.tabId !== undefined
      ) {
        options.webTask.start(run.input.tabId, run.input.prompt)
        let task = options.webTask.latest(0)!
        run.events.push({ type: 'taskLink', taskId: task.taskId })
        while (task.status === 'running' && !run.controller.signal.aborted) {
          emit({ type: 'task', task: parseTaskView({ ...task, goal: run.input.prompt })! })
          await new Promise((resolve) => setTimeout(resolve, 100))
          task = options.webTask.latest(0)!
        }
        emit({ type: 'task', task: parseTaskView({ ...task, goal: run.input.prompt })! })
        content = task.summary
        emit({ type: 'delta', content, reasoning: '' })
      } else if (run.input.mode === 'agent' && /calendar/.test(run.input.prompt)) {
        emit({
          type: 'step',
          id: 'calendar',
          label: 'Off Grid AI Desktop: calendar list events',
          status: 'done'
        })
        content = 'From your desktop calendar: demo events found.'
        emit({ type: 'delta', content, reasoning: '' })
      } else {
        const settings = await new SettingsClient(fetchTransport, options.url).get()
        const value = settings.ok ? settings.value : {}
        const stream = client.chat(
          {
            model: 'stub-model',
            messages: [
              { role: 'system', content: value.systemPrompt || 'You are a helpful assistant.' },
              ...run.conversation.turns.map(({ role, content: text }) => ({ role, content: text })),
              { role: 'user', content: run.input.prompt }
            ],
            options: requestOptions(value, undefined),
            ...(run.input.imageDataUrl ? { imageDataUrl: run.input.imageDataUrl } : {})
          },
          run.controller.signal
        )
        let metrics
        for (;;) {
          const next = await stream.next()
          if (next.done) {
            if (next.value)
              terminal = { type: 'error', kind: next.value.kind, message: next.value.message }
            else terminal = { type: 'done', ...(metrics ? { metrics } : {}) }
            break
          }
          content += next.value.content
          metrics = next.value.metrics ?? metrics
          emit({ type: 'delta', content: next.value.content, reasoning: next.value.reasoning })
        }
      }
    } catch (error) {
      terminal = {
        type: 'error',
        kind: 'desktop',
        message: error instanceof Error ? error.message : 'failed'
      }
    } finally {
      const stopped = run.controller.signal.aborted
      await options.demo.chats.put({
        ...run.conversation,
        updatedAt: Date.now(),
        turns: [
          ...run.conversation.turns,
          { role: 'user', content: run.input.prompt },
          {
            role: 'assistant',
            content: stopped
              ? content.trim()
              : terminal.type === 'error'
                ? terminal.message
                : content,
            ...(stopped ? { stopped: true } : {}),
            ...(imageDataUrl ? { image: imageDataUrl } : {})
          }
        ]
      })
      run.events.push(stopped ? { type: 'error', kind: 'aborted', message: 'Stopped.' } : terminal)
      if (
        !stopped &&
        terminal.type === 'done' &&
        run.input.mode === 'agent' &&
        /boots|shop/.test(run.input.prompt)
      ) {
        run.events.push({ type: 'suggest', text: 'Add Trail boots to the cart' })
      }
      run.done = true
    }
  }
  return async (request: ChatRequest): Promise<unknown> => {
    if (request.action === 'disconnect') {
      for (const run of runs.values()) run.controller.abort()
      return true
    }
    if (request.action === 'conversations') return options.demo.listConversations()
    if (request.action === 'start') {
      const input = parseChatStart(request.input)
      if (!input) throw new Error('invalid')
      options.requests?.push(input)
      const existing = runs.get(input.runId)
      if (existing) return snapshot(existing)
      if (
        [...runs.values()].some(
          (run) => !run.done && run.input.conversationId === input.conversationId
        )
      ) {
        throw new Error('This chat is already running.')
      }
      const prior = (await options.demo.chats.list()).find((c) => c.id === input.conversationId)
      const history = storedHistory(input, prior)
      const conversation = prior ?? {
        id: input.conversationId,
        title: input.prompt,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        origin: 'browser' as const,
        turns: []
      }
      const run: Run = {
        input,
        conversation: {
          ...conversation,
          id: input.conversationId,
          turns: history
        },
        events: [],
        controller: new AbortController(),
        done: false
      }
      await options.demo.chats.put({
        ...run.conversation,
        turns: [...history, { role: 'user', content: input.prompt }]
      })
      runs.set(input.runId, run)
      void execute(run)
      return snapshot(run)
    }
    const run = runs.get(request.runId)
    if (!run) throw new Error('run_not_found')
    if (request.action === 'stop') {
      run.controller.abort()
      const task = options.webTask.latest(0)
      if (task) options.webTask.stop(task.taskId)
      return true
    }
    if (request.action === 'guide') {
      return { accepted: true, reason: '' }
    }
    if (request.action === 'control') {
      // The scripted task only runs or stops; it has nothing to pause or hand over.
      const task = options.webTask.latest(0)
      return request.intent === 'stop' && task ? options.webTask.stop(task.taskId) : false
    }
    return snapshot(run, request.cursor)
  }
}
