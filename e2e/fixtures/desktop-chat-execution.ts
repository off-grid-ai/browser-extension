// Synthetic Desktop execution for browser tests. The browser uses sealed chat RPC;
// this fixture owns history, model requests and run lifetime, including detached observers.
import { parseTaskView } from '../../src/shared/agent/task-view'
import { ChatClient } from '../../integration-tests/fixtures/gateway/chat-client'
import { fetchTransport } from '../../src/shared/gateway/fetch-transport'
import { generateImage } from './image-client'
import { SettingsClient } from '../../src/shared/gateway/settings'
import { requestOptions } from '../../src/shared/gateway/text-settings'
import type { ChatStart } from '../../src/shared/bridge/chat'
import type { DesktopConversation } from '../../src/shared/desktop/link'
import type { StubChats } from '../../integration-tests/fixtures/desktop/stub-chats'
import type { ChatEvent } from '../../src/shared/messaging/port'
import { doneEvent } from '../../src/shared/messaging/port-metrics'
import type { GenerationMetrics } from '../../src/shared/chat/generation-metrics'
import type { ScriptedWebTask } from './desktop-web-task'

export interface Run {
  input: ChatStart
  browserId: string
  at: number
  taskId?: string
  conversation: DesktopConversation
  events: unknown[]
  controller: AbortController
  done: boolean
}

export type DesktopChatOptions = {
  chats: StubChats
  url: string
  webTask: ScriptedWebTask
  requests?: ChatStart[]
  available?: () => boolean
  hasVision?: () => boolean
}

type Terminal = Extract<ChatEvent, { type: 'done' | 'error' }>
interface Result {
  content: string
  image?: string
  terminal: Terminal
}
type Emit = (event: ChatEvent | { type: 'taskLink'; taskId: string }) => void

export function createChatExecutor(options: DesktopChatOptions) {
  const client = new ChatClient(fetchTransport, options.url)
  async function model(run: Run, emit: Emit): Promise<Result> {
    const result: Result = { content: '', terminal: { type: 'done' } }
    let metrics: GenerationMetrics | undefined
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
    for (;;) {
      const next = await stream.next()
      if (next.done) {
        if (next.value) {
          result.terminal = { type: 'error', kind: 'desktop', message: next.value.message }
        } else {
          result.terminal = doneEvent(metrics)
        }
        break
      }
      result.content += next.value.content
      if (next.value.metrics) {
        metrics = { model: 'stub-model', ...metrics, ...next.value.metrics }
      }
      emit({ type: 'delta', content: next.value.content, reasoning: next.value.reasoning })
    }
    return result
  }
  async function web(run: Run, emit: Emit): Promise<Result> {
    options.webTask.start(run.input.tabId!, run.input.prompt)
    let task = options.webTask.latest(0, run.taskId)!
    run.taskId = task.taskId
    emit({ type: 'step', id: '1', label: 'web_use', status: 'running' })
    emit({
      type: 'step',
      id: '1',
      label: 'web_use',
      status: 'done',
      summary: 'Web task started in your browser.'
    })
    emit({ type: 'taskLink', taskId: task.taskId })
    while (task.status === 'running' && !run.controller.signal.aborted) {
      emit({ type: 'task', task: parseTaskView({ ...task, goal: run.input.prompt })! })
      await new Promise((resolve) => setTimeout(resolve, 100))
      task = options.webTask.latest(0, run.taskId)!
    }
    emit({ type: 'task', task: parseTaskView({ ...task, goal: run.input.prompt })! })
    const content = run.controller.signal.aborted ? '' : task.summary
    emit({ type: 'delta', content, reasoning: '' })

    return { content, terminal: { type: 'done' } }
  }
  function calendar(emit: Emit): Result {
    emit({
      type: 'step',
      id: '1',
      label: 'calendar_list_events',
      status: 'running'
    })
    emit({
      type: 'step',
      id: '1',
      label: 'calendar_list_events',
      status: 'done',
      summary: 'Demo events found.'
    })
    const content = 'From your desktop calendar: demo events found.'
    emit({ type: 'delta', content, reasoning: '' })
    return { content, terminal: { type: 'done' } }
  }
  async function generate(run: Run, emit: Emit): Promise<Result> {
    const image = await generateImage(fetchTransport, options.url, run.input.prompt)
    if (!image.ok) {
      throw new Error(image.error.message)
    }
    emit({ type: 'image', dataUrl: image.value })
    return { content: '', image: image.value, terminal: { type: 'done' } }
  }
  async function reply(run: Run, emit: Emit): Promise<Result> {
    if (run.input.mode === 'image') {
      return generate(run, emit)
    }
    if (run.input.mode === 'agent') {
      if (/boots|shop/.test(run.input.prompt) && run.input.tabId !== undefined) {
        return web(run, emit)
      }
      if (/calendar/.test(run.input.prompt)) {
        return calendar(emit)
      }
    }
    return model(run, emit)
  }
  async function save(run: Run, result: Result): Promise<void> {
    const stopped = run.controller.signal.aborted
    try {
      await options.chats.put({
        ...run.conversation,
        updatedAt: Date.now(),
        turns: [
          ...run.conversation.turns,
          { role: 'user', content: run.input.prompt },
          {
            role: 'assistant',
            content: stopped
              ? result.content.trim()
              : result.terminal.type === 'error'
                ? result.terminal.message
                : result.content,
            ...(stopped ? { stopped: true } : {}),
            ...(result.image ? { image: result.image } : {})
          }
        ]
      })
    } catch {
      result.terminal = {
        type: 'error',
        kind: stopped ? 'aborted' : 'desktop',
        message: 'Desktop could not save the answer.'
      }
    }
  }
  function end(run: Run, result: Result): void {
    run.events.push(result.terminal)
    if (
      !run.controller.signal.aborted &&
      result.terminal.type === 'done' &&
      run.input.mode === 'agent' &&
      /boots|shop/.test(run.input.prompt)
    ) {
      run.events.push({ type: 'suggest', text: 'Add Trail boots to the cart' })
    }
    run.done = true
    run.at = Date.now()
  }
  return async (run: Run): Promise<void> => {
    const emit: Emit = (event) => {
      if (!run.controller.signal.aborted) {
        run.events.push(event)
        run.at = Date.now()
      }
    }
    let result: Result = { content: '', terminal: { type: 'done' } }
    emit({
      type: 'accepted',
      usedPageText: !!run.input.pageText,
      usedImage: !!run.input.imageDataUrl && (options.hasVision?.() ?? true)
    })
    try {
      result = await reply(run, emit)
    } catch (error) {
      result.terminal = {
        type: 'error',
        kind: 'desktop',
        message: error instanceof Error ? error.message : 'Desktop could not finish the request.'
      }
    }
    if (run.controller.signal.aborted) {
      result.terminal = { type: 'error', kind: 'aborted', message: 'Stopped.' }
    }
    await save(run, result)
    end(run, result)
  }
}
