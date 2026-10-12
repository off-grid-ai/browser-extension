import { describe, expect, it } from 'vitest'
import { portFrame, type ChatEvent } from '@shared/messaging/port'
import type { PersistedTurn } from '@shared/chat/persisted'
import { createChatSessions, tabIdOf, type SessionDeps } from './chat-sessions'
import { MAX_PROMPT_CHARS } from '@shared/bridge/chat'
import { historyFor, initialState, reduce } from './chat-state'

/** A fake worker link per tab: records what was posted, and lets a test push events back. */
function harness() {
  const links: Array<{
    posted: unknown[]
    closed: boolean
    emit: (e: ChatEvent, runId?: string) => void
    gone: () => void
  }> = []
  const saved: Array<{ chatId: string; turns: readonly PersistedTurn[] }> = []
  const bound: Record<string, string | null> = {}
  let ids = 0
  const deps: SessionDeps = {
    connect(onEvent, onGone) {
      const link = {
        posted: [] as unknown[],
        closed: false,
        emit: (e: ChatEvent, runId?: string) => {
          const start = [...link.posted]
            .reverse()
            .find((raw) => (raw as { frame: { type: string } }).frame.type === 'start') as
            { frame: { runId: string } } | undefined
          onEvent(portFrame(e, runId ?? start?.frame.runId ?? 'resumed-run'))
        },
        gone: onGone
      }
      links.push(link)
      return { post: (f) => link.posted.push(f), close: () => (link.closed = true) }
    },
    save: (chatId, turns) => saved.push({ chatId, turns }),
    bind: (tab, chatId) => (bound[tab] = chatId),
    newId: () => `chat-${++ids}`,
    now: () => 0
  }
  return { sessions: createChatSessions(deps), links, saved, bound }
}

const sendIn = (h: ReturnType<typeof harness>, tab: string, prompt: string) =>
  h.sessions.start(
    tab,
    { prompt, model: 'm', history: [] },
    reduce(h.sessions.get(tab).state, { type: 'send', prompt })
  )

const delta = (content: string): ChatEvent => ({ type: 'delta', content, reasoning: '' })

describe('chat sessions, one per tab', () => {
  it('continues a selected saved branch and routes queued follow-ups to its Desktop identity', () => {
    const h = harness()
    h.sessions.open('1', {
      id: 'original-chat',
      turns: [
        { role: 'user', content: 'Question', desktopTurnIndex: 0 },
        { role: 'assistant', content: 'First answer', desktopTurnIndex: 1 }
      ]
    })
    const original = h.sessions.get('1').state
    h.sessions.start(
      '1',
      { prompt: 'Question', model: 'm', branch: true, branchFrom: 0 },
      reduce(original, { type: 'again' })
    )
    h.links[0]!.emit({ type: 'identity', conversationId: 'regenerated-chat' })
    h.links[0]!.emit(delta('Second answer'))
    h.links[0]!.emit({ type: 'done' })
    expect(h.sessions.get('1').chatId).toBe('regenerated-chat')
    h.sessions.edit('1', { type: 'show', index: 1, version: 0 })
    expect(h.bound['1']).toBe('original-chat')
    expect(h.saved.at(-1)?.chatId).toBe('original-chat')
    h.sessions.enqueue('1', 'Continue the chosen answer')
    const prompt = h.sessions.takeNext('1')!
    const chosen = h.sessions.get('1').state
    h.sessions.start(
      '1',
      { prompt, model: 'm', history: historyFor(chosen) },
      reduce(chosen, { type: 'send', prompt })
    )
    expect(h.links[0]!.posted.at(-1)).toMatchObject({
      frame: {
        type: 'start',
        conversationId: 'original-chat',
        branch: true,
        branchFrom: 2
      }
    })
    expect((h.links[0]!.posted.at(-1) as { frame: object }).frame).not.toHaveProperty('history')
    h.links[0]!.emit({ type: 'identity', conversationId: 'continued-chat' })
    h.sessions.edit('1', { type: 'show', index: 1, version: 1 })
    expect(h.bound['1']).toBe('continued-chat')
    expect(h.sessions.get('1').state.messages).toHaveLength(4)
    h.links[0]!.emit(delta('Follow-up answer'))
    h.links[0]!.emit({ type: 'done' })
    expect(h.sessions.get('1').state.messages.at(-1)?.content).toBe('Follow-up answer')
  })

  it('a tab nobody used shows a fresh chat', () => {
    const h = harness()
    expect(h.sessions.get('7')).toEqual({ chatId: null, state: initialState, queue: [] })
    expect(h.sessions.has('7')).toBe(false)
    h.sessions.open('7', null)
    expect(h.sessions.has('7')).toBe(true)
  })

  it('keeps a run in its own tab while another tab starts its own', () => {
    const h = harness()
    sendIn(h, '1', 'find boots')
    sendIn(h, '2', 'summarise this')
    expect(h.links).toHaveLength(2)
    h.links[0]?.emit(delta('Boots found'))
    h.links[1]?.emit(delta('A summary'))
    expect(h.sessions.get('1').state.messages.at(-1)?.content).toBe('Boots found')
    expect(h.sessions.get('2').state.messages.at(-1)?.content).toBe('A summary')
    expect(h.sessions.get('1').chatId).not.toBe(h.sessions.get('2').chatId)
  })

  it('binds a tab to its chat on the first send, so reopening the panel finds it', () => {
    const h = harness()
    sendIn(h, '1', 'q')
    expect(h.bound['1']).toBe('chat-1')
  })

  it('saves a turn once it settles, not mid-stream', () => {
    const h = harness()
    sendIn(h, '1', 'q')
    h.links[0]?.emit(delta('a'))
    expect(h.saved).toHaveLength(0)
    h.links[0]?.emit({ type: 'done' })
    expect(h.saved).toEqual([{ chatId: 'chat-1', turns: expect.any(Array) as unknown }])
    expect(h.saved[0]?.turns.map((t) => t.content)).toEqual(['q', 'a'])
  })

  it('opening a saved chat in a tab never re-saves it', () => {
    const h = harness()
    h.sessions.open('1', {
      id: 'old',
      turns: [
        { role: 'user', content: 'q' },
        { role: 'assistant', content: 'a' }
      ]
    })
    expect(h.sessions.get('1').chatId).toBe('old')
    expect(h.sessions.get('1').state.messages).toHaveLength(2)
    expect(h.saved).toHaveLength(0)
    expect(h.bound['1']).toBe('old')
  })

  it('New chat detaches, keeps what it had, and ignores late tokens', () => {
    const h = harness()
    sendIn(h, '1', 'q')
    h.links[0]?.emit(delta('partial'))
    h.sessions.open('1', null)
    expect(h.links[0]?.closed).toBe(true)
    expect(h.links[0]?.posted).toHaveLength(1)
    expect(h.saved[0]?.turns.map((t) => t.content)).toEqual(['q', 'partial'])
    h.links[0]?.emit(delta(' late'))
    expect(h.sessions.get('1').state).toEqual(initialState)
  })

  it('a closed tab detaches its run, saves the local transcript and forgets the binding', () => {
    const h = harness()
    sendIn(h, '1', 'q')
    h.links[0]?.emit(delta('a'))
    h.sessions.drop('1')
    expect(h.links[0]?.closed).toBe(true)
    expect(h.links[0]?.posted).toHaveLength(1)
    expect(h.saved).toHaveLength(1)
    expect(h.bound['1']).toBeNull()
    expect(h.sessions.get('1').chatId).toBeNull()
    h.sessions.drop('1')
  })

  it('cancel stops only that tab', () => {
    const h = harness()
    sendIn(h, '1', 'q')
    sendIn(h, '2', 'q')
    h.sessions.cancel('2')
    expect(h.links[0]?.posted).toHaveLength(1)
    expect(h.links[1]?.posted.at(-1)).toEqual(portFrame({ type: 'cancel' }))
  })

  it('a worker that dies holds the queue; only an active turn gets an error', () => {
    const h = harness()
    sendIn(h, '1', 'q')
    h.links[0]?.gone()
    expect(h.sessions.get('1').state.busy).toBe(false)
    expect(h.sessions.get('1').state.messages.at(-1)?.error).toBeTruthy()
    sendIn(h, '1', 'again')
    expect(h.links).toHaveLength(2)
    h.links[1]?.emit({ type: 'done' })
    const before = h.sessions.get('1')
    h.links[1]?.gone()
    expect(h.sessions.get('1').state.messages).toEqual(before.state.messages)
    expect(h.sessions.get('1').state.queueHold).toBe('failure')
    expect(h.sessions.get('1').state.messages.at(-1)?.error).toBeUndefined()
  })

  it('a local edit is saved and seen by subscribers', () => {
    const h = harness()
    sendIn(h, '1', 'q')
    h.links[0]?.emit({ type: 'done' })
    let seen = 0
    const off = h.sessions.subscribe(() => seen++)
    h.sessions.edit('1', { type: 'show', index: 1, version: 0 })
    off()
    h.sessions.edit('1', { type: 'show', index: 1, version: 0 })
    expect(seen).toBe(1)
    expect(h.saved).toHaveLength(3)
  })

  it('a chat started before the tab was known moves to that tab, and keeps streaming there', () => {
    const h = harness()
    sendIn(h, '', 'early question')
    h.sessions.adopt('', '5')
    expect(h.sessions.has('')).toBe(false)
    expect(h.bound).toEqual({ '': null, '5': 'chat-1' })
    h.links[0]?.emit(delta('answer'))
    expect(h.sessions.get('5').state.messages.map((m) => m.content)).toEqual([
      'early question',
      'answer'
    ])
  })

  it('never adopts over a tab that already has a chat, or from nothing', () => {
    const h = harness()
    h.sessions.adopt('', '5')
    expect(h.sessions.has('5')).toBe(false)
    sendIn(h, '', 'a')
    sendIn(h, '5', 'b')
    h.sessions.adopt('', '5')
    expect(h.sessions.get('5').state.messages[0]?.content).toBe('b')
    expect(h.sessions.get('').state.messages[0]?.content).toBe('a')
  })

  it("sends the chat's tab with each run, so an agent drives that tab", () => {
    const h = harness()
    sendIn(h, '42', 'q')
    sendIn(h, 'panel', 'q')
    expect(h.links[0]?.posted[0]).toMatchObject({ frame: { type: 'start', tabId: 42 } })
    expect(h.links[1]?.posted[0]).not.toMatchObject({ frame: { tabId: expect.anything() } })
  })

  it("reads the page in front, while a task's copy shows the chat that started it", () => {
    const h = harness()
    // Chat 42's task works in its copy, tab 77, which is in front now.
    h.sessions.start(
      '42',
      { prompt: 'and the price?', model: 'm', history: [], tabId: 77 },
      reduce(h.sessions.get('42').state, { type: 'send', prompt: 'and the price?' })
    )
    expect(h.links[0]?.posted[0]).toMatchObject({ frame: { type: 'start', tabId: 77 } })
    // The turn still belongs to chat 42.
    expect(h.sessions.get('42').state.messages[0]?.content).toBe('and the price?')
    expect(h.bound['42']).toBeDefined()
  })

  it('takes a tab id only from a browser tab key', () => {
    expect(tabIdOf('7')).toEqual({ tabId: 7 })
    expect(tabIdOf('panel')).toEqual({})
    expect(tabIdOf('')).toEqual({})
  })

  it('queues messages per tab, and sends them together once the reply ends', () => {
    const h = harness()
    h.sessions.enqueue('1', 'also check sizes')
    h.sessions.enqueue('1', '   ')
    h.sessions.enqueue('1', 'and colours')
    h.sessions.enqueue('2', 'other tab')
    expect(h.sessions.get('1').queue.map((q) => q.text)).toEqual([
      'also check sizes',
      'and colours'
    ])
    expect(h.sessions.takeNext('1')).toBe('also check sizes\n\nand colours')
    expect(h.sessions.get('1').queue).toEqual([])
    expect(h.sessions.get('2').queue).toHaveLength(1)
    expect(h.sessions.takeNext('1')).toBeNull()
  })

  it('removes a queued message, or sends one now on its own', () => {
    const h = harness()
    for (const t of ['a', 'b', 'c']) {
      h.sessions.enqueue('1', t)
    }
    h.sessions.unqueue('1', 0)
    h.sessions.sendQueuedNow('1', 1)
    expect(h.sessions.takeNext('1')).toBe('c')
    expect(h.sessions.get('1').queue).toEqual([{ text: 'b' }])
  })

  it('queues what is sent now from the composer ahead of the rest', () => {
    const h = harness()
    h.sessions.enqueue('1', 'later')
    h.sessions.enqueue('1', 'urgent', true)
    expect(h.sessions.takeNext('1')).toBe('urgent')
    expect(h.sessions.takeNext('1')).toBe('later')
  })
})

it('drops stale identity, resume, deltas and stop errors on a reused panel port', () => {
  const h = harness()
  sendIn(h, '1', 'first')
  const firstRun = h.sessions.get('1').state.runId!
  h.sessions.start(
    '1',
    { prompt: 'second', model: 'm' },
    reduce(initialState, { type: 'send', prompt: 'second' })
  )
  const link = h.links[0]!
  for (const event of [
    { type: 'identity', conversationId: 'stale-chat' } as const,
    { type: 'resume', conversationId: 'stale-chat', prompt: 'old', history: [] } as const,
    delta('late'),
    { type: 'error', kind: 'aborted', message: 'Stopped.' } as const
  ])
    link.emit(event, firstRun)
  expect(h.sessions.get('1').chatId).not.toBe('stale-chat')
  expect(h.sessions.get('1').state.busy).toBe(true)
  expect(h.sessions.get('1').state.messages.at(-1)?.content).toBe('')
  link.emit(delta('second reply'))
  link.emit({ type: 'done' })
  expect(h.sessions.get('1').state.messages.at(-1)?.content).toBe('second reply')
})

describe('prompt limits', () => {
  it('does not post an over-long prompt', () => {
    const h = harness()
    sendIn(h, '1', 'x'.repeat(MAX_PROMPT_CHARS + 1))
    expect(h.links).toHaveLength(0)
    expect(h.sessions.get('1').chatId).toBeNull()
  })
})

describe('queue holds on worker events', () => {
  it.each(['error', 'busy disconnect', 'idle disconnect'])(
    'keeps queued drafts after %s',
    (ending) => {
      const h = harness()
      sendIn(h, '1', 'first')
      h.sessions.enqueue('1', 'kept draft')
      const link = h.links[0]!
      if (ending === 'error') {
        link.emit({ type: 'error', kind: 'desktop', message: 'Failed.' })
      } else {
        if (ending === 'idle disconnect') {
          link.emit({ type: 'done' })
        }
        link.gone()
      }
      expect(h.sessions.get('1').state.queueHold).toBe('failure')
      expect(h.sessions.get('1').queue).toEqual([{ text: 'kept draft' }])
      expect(h.links).toHaveLength(1)
      expect(link.posted).toHaveLength(1)
      h.sessions.edit('1', { type: 'queue', signal: 'resume' })
      expect(h.sessions.get('1').state.queueHold).toBeUndefined()
      expect(h.sessions.get('1').queue).toEqual([{ text: 'kept draft' }])
    }
  )
})

it.each(['new-chat', 'switch-chat'] as const)(
  '%s detaches and reopening uses the existing resume path',
  (action) => {
    const h = harness()
    sendIn(h, '1', 'Keep working')
    const id = h.sessions.get('1').chatId!
    h.sessions.open('1', action === 'new-chat' ? null : { id: 'other', turns: [] })
    expect(h.links[0]?.closed).toBe(true)
    expect(h.links[0]?.posted).toHaveLength(1)
    h.sessions.open('1', { id, turns: [] })
    const resumed = h.links.at(-1)!
    expect(resumed.posted).toEqual([portFrame({ type: 'resume', conversationId: id })])
    resumed.emit({ type: 'resume', conversationId: id, prompt: 'Keep working', history: [] })
    expect(h.sessions.get('1').state.busy).toBe(true)
    resumed.emit(delta('Continued in Desktop'))
    resumed.emit({ type: 'done' })
    expect(h.sessions.get('1').state.messages.at(-1)?.content).toBe('Continued in Desktop')
  }
)

it('detaches a retained tab view and resumes when it comes back, keeping its queue', () => {
  const h = harness()
  h.sessions.attach('unknown')
  h.sessions.detach('unknown', 'close-panel')
  expect(h.sessions.has('unknown')).toBe(false)
  sendIn(h, '1', 'Keep working')
  h.sessions.enqueue('1', 'Next')
  h.sessions.detach('1', 'switch-chat')
  expect(h.links[0]?.closed).toBe(true)
  expect(h.links[0]?.posted).toHaveLength(1)
  h.links[0]?.gone()
  h.sessions.attach('1')
  h.sessions.attach('1')
  expect(h.links).toHaveLength(2)
  expect(h.links[1]?.posted).toEqual([portFrame({ type: 'resume', conversationId: 'chat-1' })])
  expect(h.sessions.get('1').queue).toEqual([{ text: 'Next' }])
})
