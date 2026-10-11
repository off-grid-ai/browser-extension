// A contract-faithful external Desktop for browser tests. The browser uses sealed chat RPC;
// this fixture owns history, model requests and run lifetime, including detached observers.
import { parseTaskView } from '../../src/shared/agent/task-view'
import { GatewayClient } from '../../src/shared/gateway/client'
import { fetchTransport } from '../../src/shared/gateway/fetch-transport'
import { MediaClient } from '../../src/shared/gateway/media'
import { SettingsClient } from '../../src/shared/gateway/settings'
import { requestOptions } from '../../src/shared/gateway/text-settings'
import type { ChatRequest, ChatRead, ChatStart } from '../../src/shared/bridge/chat'
import type { DesktopLink, DesktopConversation } from '../../src/shared/desktop/link'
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
  demo: DesktopLink
  url: string
  webTask: ScriptedWebTask
  requests?: ChatStart[]
}) {
  const runs = new Map<string, Run>()
  const client = new GatewayClient(fetchTransport, options.url)
  const snapshot = (run: Run, cursor = 0): ChatRead => ({
    ...run.input,
    history: run.conversation.turns.map(({ role, content }) => ({ role, content })),
    cursor: run.events.length,
    events: run.events.slice(cursor),
    done: run.done
  })
  async function execute(run: Run) {
    let content = ''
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
        const result = await new MediaClient(fetchTransport, options.url).generateImage(
          run.input.prompt
        )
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
              emit({ type: 'error', kind: next.value.kind, message: next.value.message })
            else emit({ type: 'done', ...(metrics ? { metrics } : {}) })
            break
          }
          content += next.value.content
          metrics = next.value.metrics ?? metrics
          emit({ type: 'delta', content: next.value.content, reasoning: next.value.reasoning })
        }
      }
      await options.demo.putConversation({
        ...run.conversation,
        updatedAt: Date.now(),
        turns: [
          ...run.conversation.turns,
          { role: 'user', content: run.input.prompt },
          { role: 'assistant', content, ...(imageDataUrl ? { imageDataUrl } : {}) }
        ]
      })
      if (
        !run.events.some(
          (event) => (event as ChatEvent).type === 'done' || (event as ChatEvent).type === 'error'
        )
      )
        emit({ type: 'done' })
      if (run.input.mode === 'agent' && /boots|shop/.test(run.input.prompt))
        emit({ type: 'suggest', text: 'Add Trail boots to the cart' })
    } catch (error) {
      emit({
        type: 'error',
        kind: 'desktop',
        message: error instanceof Error ? error.message : 'failed'
      })
    } finally {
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
      options.requests?.push(request.input)
      const existing = runs.get(request.input.runId)
      if (existing) return snapshot(existing)
      const input = {
        ...request.input,
        ...(request.input.branch ? { conversationId: crypto.randomUUID() } : {})
      }
      const prior = (await options.demo.listConversations()).find(
        (c) => c.id === request.input.conversationId
      )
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
          turns: input.branch ? (input.history ?? []) : conversation.turns
        },
        events: [],
        controller: new AbortController(),
        done: false
      }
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
      run.events.push({ type: 'error', kind: 'aborted', message: 'Stopped.' })
      run.done = true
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
