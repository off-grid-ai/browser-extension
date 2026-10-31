// Desktop owns the transcript and run lifetime; browsers observe their own runs.
import { storedHistory } from './desktop-chat-history'
import { parseChatStart, MAX_HISTORY_TURNS, MAX_TURN_CHARS } from '../../src/shared/bridge/chat'
import type { ChatRequest, ChatRead, ChatStart } from '../../src/shared/bridge/chat'
import type { PairedBrowser } from '../../integration-tests/fixtures/bridge/service'
import { createChatExecutor, type DesktopChatOptions, type Run } from './desktop-chat-execution'

export function createDesktopChat(options: DesktopChatOptions) {
  const runs = new Map<string, Run>()
  const execute = createChatExecutor(options)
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
  function trimRuns() {
    for (const [id, run] of runs) {
      if (run.done && Date.now() - run.at > 60 * 60 * 1000) {
        runs.delete(id)
      }
    }
    if (runs.size >= 50) {
      const oldest = [...runs.entries()].find(([, run]) => run.done)
      if (oldest) {
        runs.delete(oldest[0])
      } else {
        throw new Error('Desktop is busy. Wait for a run to finish.')
      }
    }
  }
  const own = (browser: PairedBrowser, id: string): Run => {
    const run = runs.get(id)
    if (!run || run.browserId !== browser.id) {
      throw new Error('run_not_found')
    }
    return run
  }
  async function startRun(requested: ChatStart, browser: PairedBrowser) {
    const input = parseChatStart(requested)
    if (!input) {
      throw new Error('invalid')
    }
    options.requests?.push(input)
    const existing = runs.get(input.runId)
    if (existing) {
      return snapshot(own(browser, input.runId))
    }
    trimRuns()
    if (
      [...runs.values()].some(
        (run) => !run.done && run.input.conversationId === input.conversationId
      )
    ) {
      throw new Error('This chat is already running.')
    }
    const prior = (await options.chats.list()).find((c) => c.id === input.conversationId)
    const history = storedHistory(input, prior)
    const conversation = (prior?.id === input.conversationId ? prior : undefined) ?? {
      id: input.conversationId,
      title: input.prompt.slice(0, 48) || 'Chat',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      origin: 'browser' as const,
      turns: []
    }
    const run: Run = {
      input,
      browserId: browser.id,
      at: Date.now(),
      conversation: {
        ...conversation,
        id: input.conversationId,
        turns: history
      },
      events: [],
      controller: new AbortController(),
      done: false
    }
    await options.chats.put({
      ...run.conversation,
      turns: [...history, { role: 'user', content: input.prompt }]
    })
    runs.set(input.runId, run)
    void execute(run)
    return snapshot(run)
  }
  function stop(run: Run) {
    if (run.done) {
      return
    }
    run.controller.abort()
    if (run.taskId) {
      options.webTask.stop(run.taskId)
    }
  }
  return async (request: ChatRequest, browser: PairedBrowser): Promise<unknown> => {
    if (options.available?.() === false) {
      if (request.action === 'disconnect') {
        return true
      }
      throw new Error('chat_unavailable')
    }
    if (request.action === 'disconnect') {
      for (const run of runs.values()) {
        if (run.browserId === browser.id) {
          stop(run)
        }
      }
      return true
    }
    if (request.action === 'conversations') {
      return options.chats.list()
    }
    if (request.action === 'start') {
      return startRun(request.input, browser)
    }
    const run = own(browser, request.runId)
    if (request.action === 'stop') {
      stop(run)
      return true
    }
    if (request.action === 'guide') {
      return run.taskId
        ? { accepted: true, reason: '' }
        : { accepted: false, reason: 'This chat has no running task.' }
    }
    if (request.action === 'control') {
      // The scripted task runs, stops, and hands over when it waits for the person.
      if (!run.taskId) {
        return false
      }
      if (request.intent === 'stop') {
        return options.webTask.stop(run.taskId)
      }
      return request.intent === 'takeover' ? options.webTask.takeover(run.taskId) : false
    }
    return snapshot(run, request.cursor)
  }
}
