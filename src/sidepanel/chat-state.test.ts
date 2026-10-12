import { describe, expect, it } from 'vitest'
import {
  historyFor,
  MAX_FRAMES,
  IMAGE_PLACEHOLDER,
  initialState,
  lastPrompt,
  reduce,
  transcriptFor,
  type ChatState
} from './chat-state'
import { canDrainQueue, queueHoldAfter, queueNeedsAction } from './chat-queue'
import type { ChatEvent } from '@shared/messaging/port'

// The reducer is tested directly rather than through a render. Every case below is an
// ORDERING question — a delta after an error, a done with no deltas, a cancel racing the
// first token — and those are precisely the ones a render test cannot reach reliably.

const send = (s: ChatState, prompt = 'q') => reduce(s, { type: 'send', prompt })
const event = (s: ChatState, e: ChatEvent) => reduce(s, { type: 'event', event: e })
const delta = (content: string): ChatEvent => ({ type: 'delta', content, reasoning: '' })

describe('send', () => {
  it('appends the user turn and an open assistant turn', () => {
    const s = send(initialState)
    expect(s.messages).toEqual([
      { role: 'user', content: 'q' },
      { role: 'assistant', content: '', streaming: true }
    ])
    expect(s.busy).toBe(true)
  })

  it('resets the context flags for the new turn', () => {
    // Otherwise the panel would keep claiming it used a screenshot on a later plain turn.
    let s = event(send(initialState), { type: 'accepted', usedPageText: true, usedImage: true })
    s = event(s, { type: 'done' })
    s = send(s, 'second')
    expect(s.usedPageText).toBe(false)
    expect(s.usedImage).toBe(false)
  })
})

describe('delta', () => {
  it('accumulates into the open assistant turn', () => {
    let s = send(initialState)
    s = event(s, delta('Hello'))
    s = event(s, delta(' world'))
    expect(s.messages.at(-1)?.content).toBe('Hello world')
    expect(s.messages.at(-1)?.streaming).toBe(true)
  })

  it('ignores an empty delta rather than repainting', () => {
    // A frame with neither content nor reasoning changes nothing.
    const s = send(initialState)
    const after = event(s, delta(''))
    expect(after.messages).toEqual(s.messages)
  })

  it('drops a delta that arrives with no open turn', () => {
    // Inventing a turn here would put text on screen the user never asked for.
    const s = event(initialState, delta('unsolicited'))
    expect(s.messages).toEqual([])
  })

  it('drops a delta that arrives AFTER the turn was stopped', () => {
    // The real race: cancel lands, the stop renders, and one more in-flight frame arrives.
    let s = send(initialState)
    s = event(s, delta('partial'))
    s = event(s, { type: 'error', kind: 'aborted', message: 'Stopped.' })
    s = event(s, delta(' late token'))
    expect(s.messages.at(-1)?.content).toBe('partial')
    expect(s.messages.at(-1)?.stopped).toBe(true)
  })

  it('drops a delta that arrives after done', () => {
    let s = send(initialState)
    s = event(s, delta('complete'))
    s = event(s, { type: 'done' })
    s = event(s, delta(' extra'))
    expect(s.messages.at(-1)?.content).toBe('complete')
  })
})

describe('done', () => {
  it('closes the open turn and clears busy', () => {
    let s = event(send(initialState), delta('answer'))
    s = event(s, { type: 'done' })
    expect(s.busy).toBe(false)
    expect(s.messages.at(-1)?.streaming).toBe(false)
  })

  it('handles done with no deltas at all', () => {
    // A model that produced nothing. Must not hang the UI on a spinner.
    const s = event(send(initialState), { type: 'done' })
    expect(s.busy).toBe(false)
    expect(s.messages.at(-1)).toEqual({ role: 'assistant', content: '', streaming: false })
  })
})

describe('error', () => {
  it('attaches the message to the open turn and keeps partial text', () => {
    let s = event(send(initialState), delta('as far as it got'))
    s = event(s, { type: 'error', kind: 'stream-interrupted', message: 'Connection dropped.' })
    expect(s.messages.at(-1)).toEqual({
      role: 'assistant',
      content: 'as far as it got',
      streaming: false,
      error: 'Connection dropped.'
    })
    expect(s.busy).toBe(false)
  })

  it('does not invent a turn when there is nothing open', () => {
    const s = event(initialState, { type: 'error', kind: 'x', message: 'boom' })
    expect(s.messages).toEqual([])
    expect(s.busy).toBe(false)
  })
})

describe('accepted', () => {
  it('records what context the worker actually used', () => {
    // The UI reports what was SENT, not what the user toggled — those can differ when
    // extraction fails, and claiming otherwise is a lie about the user's privacy.
    const s = event(send(initialState), { type: 'accepted', usedPageText: true, usedImage: false })
    expect(s.usedPageText).toBe(true)
    expect(s.usedImage).toBe(false)
  })

  it('tags the user turn it belongs to, so the transcript can show what was attached', () => {
    let s = event(send(initialState, 'first'), { type: 'done' })
    s = event(send(s, 'second'), { type: 'accepted', usedPageText: true, usedImage: true })
    expect(s.messages[0]?.context).toBeUndefined()
    expect(s.messages[2]?.context).toEqual({ page: true, image: true })
  })

  it('is harmless with no user turn', () => {
    const s = event(initialState, { type: 'accepted', usedPageText: true, usedImage: false })
    expect(s.messages).toEqual([])
  })
})

describe('retract', () => {
  it('drops the last question and its answer', () => {
    let s = event(event(send(initialState, 'one'), delta('a1')), { type: 'done' })
    s = event(event(send(s, 'two'), delta('a2')), { type: 'done' })
    s = reduce(s, { type: 'retract' })
    expect(s.messages.map((m) => m.content)).toEqual(['one', 'a1'])
  })

  it('does nothing while a turn is streaming', () => {
    const s = send(initialState)
    expect(reduce(s, { type: 'retract' })).toBe(s)
  })

  it('is a no-op on an empty transcript', () => {
    expect(reduce(initialState, { type: 'retract' }).messages).toEqual([])
  })
})

describe('lastPrompt', () => {
  it('returns the latest question', () => {
    let s = event(event(send(initialState, 'one'), delta('a1')), { type: 'done' })
    s = event(send(s, 'two'), { type: 'done' })
    expect(lastPrompt(s)).toBe('two')
  })

  it('is null with nothing asked', () => {
    expect(lastPrompt(initialState)).toBeNull()
  })
})

describe('disconnected', () => {
  it('closes an open turn with an explanation', () => {
    let s = event(send(initialState), delta('half an answer'))
    s = reduce(s, { type: 'disconnected' })
    expect(s.busy).toBe(false)
    expect(s.messages.at(-1)?.content).toBe('half an answer')
    expect(s.messages.at(-1)?.error).toMatch(/dropped/)
  })

  it('leaves a settled transcript alone', () => {
    let s = event(send(initialState), delta('done answer'))
    s = event(s, { type: 'done' })
    const before = s.messages
    s = reduce(s, { type: 'disconnected' })
    expect(s.messages).toEqual(before)
  })
})

describe('clear', () => {
  it('resets to the initial state', () => {
    let s = event(send(initialState), delta('text'))
    s = reduce(s, { type: 'clear' })
    expect(s).toEqual(initialState)
  })
})

describe('invariants', () => {
  it('never holds more than one streaming message', () => {
    // The whole point of the reducer. Two open turns would make deltas ambiguous.
    let s = initialState
    for (let i = 0; i < 5; i++) {
      s = send(s, `q${i}`)
      s = event(s, delta(`a${i}`))
      s = event(s, { type: 'done' })
    }
    s = send(s, 'final')
    expect(s.messages.filter((m) => m.streaming)).toHaveLength(1)
    expect(s.messages.at(-1)?.streaming).toBe(true)
  })

  it('keeps user and assistant turns strictly alternating', () => {
    let s = initialState
    for (let i = 0; i < 3; i++) {
      s = send(s, `q${i}`)
      s = event(s, { type: 'done' })
    }
    expect(s.messages.map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
      'assistant'
    ])
  })

  it('does not mutate the previous state object', () => {
    const before = send(initialState)
    const snapshot = JSON.stringify(before)
    event(before, delta('x'))
    expect(JSON.stringify(before)).toBe(snapshot)
  })
})

describe('historyFor', () => {
  const settled = (s: ChatState) => reduce(s, { type: 'event', event: { type: 'done' } })

  it('is empty for a fresh conversation', () => {
    expect(historyFor(initialState)).toEqual([])
  })

  it('replays settled turns in order', () => {
    // This is the fix for the "treats every message as a single message" bug: the panel
    // owns the transcript because the MV3 worker is terminated on idle and cannot.
    let s = settled(event(send(initialState, 'first q'), delta('first a')))
    s = settled(event(send(s, 'second q'), delta('second a')))

    expect(historyFor(s)).toEqual([
      { role: 'user', content: 'first q' },
      { role: 'assistant', content: 'first a' },
      { role: 'user', content: 'second q' },
      { role: 'assistant', content: 'second a' }
    ])
  })

  it('excludes the turn still streaming', () => {
    // Its content is incomplete; replaying it would send a half sentence as fact.
    let s = settled(event(send(initialState, 'q1'), delta('a1')))
    s = event(send(s, 'q2'), delta('partial'))
    expect(historyFor(s)).toEqual([
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: 'a1' }
    ])
  })

  it('drops an empty assistant turn AND the question it failed to answer', () => {
    // A turn that errored before any token would otherwise replay as a question the model
    // apparently refused, which changes how it answers the next one.
    let s = settled(event(send(initialState, 'q1'), delta('a1')))
    s = event(send(s, 'q2'), { type: 'error', kind: 'x', message: 'failed' })
    expect(historyFor(s)).toEqual([
      { role: 'user', content: 'q1' },
      { role: 'assistant', content: 'a1' }
    ])
  })

  it('keeps a partial answer that errored, since the user can see it', () => {
    let s = event(send(initialState, 'q'), delta('as far as it got'))
    s = event(s, { type: 'error', kind: 'stream-interrupted', message: 'dropped' })
    expect(historyFor(s)).toEqual([
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'as far as it got' }
    ])
  })

  it('always yields pairs starting with a user turn', () => {
    let s = initialState
    for (let i = 0; i < 4; i++) {
      s = settled(event(send(s, `q${i}`), delta(`a${i}`)))
    }
    const h = historyFor(s)
    expect(h).toHaveLength(8)
    expect(h.filter((_, i) => i % 2 === 0).every((t) => t.role === 'user')).toBe(true)
  })
})

describe('historyFor — never ends on a user turn', () => {
  it('drops a dangling question when its answer is still streaming', () => {
    let s = reduce(event(send(initialState, 'q1'), delta('a1')), {
      type: 'event',
      event: { type: 'done' }
    })
    s = event(send(s, 'q2'), delta('partial'))
    const h = historyFor(s)
    expect(h.at(-1)?.role).toBe('assistant')
    expect(h.map((t) => t.content)).toEqual(['q1', 'a1'])
  })

  it('yields nothing when the only turn is an unanswered question', () => {
    const s = send(initialState, 'q')
    expect(historyFor(s)).toEqual([])
  })
})

describe('generated images', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo='
  const drawn = () =>
    event(event(send(initialState, 'a fox'), { type: 'image', dataUrl: PNG }), { type: 'done' })

  it('attaches the image to the open answer and settles it', () => {
    const s = drawn()
    expect(s.messages.at(-1)).toEqual({
      role: 'assistant',
      content: '',
      streaming: false,
      image: PNG
    })
    expect(s.busy).toBe(false)
  })

  it('tells the model a placeholder, never the pixels', () => {
    expect(historyFor(drawn())).toEqual([
      { role: 'user', content: 'a fox' },
      { role: 'assistant', content: IMAGE_PLACEHOLDER }
    ])
  })

  it('stores the image so a reopened chat shows it', () => {
    expect(transcriptFor(drawn())).toEqual([
      { role: 'user', content: 'a fox' },
      { role: 'assistant', content: '', image: PNG }
    ])
  })

  it('restores an image turn', () => {
    const s = reduce(initialState, { type: 'restore', turns: transcriptFor(drawn()) })
    expect(s.messages[1]?.image).toBe(PNG)
  })

  it('keeps the image through a later error on the same turn', () => {
    let s = event(send(initialState, 'a fox'), { type: 'image', dataUrl: PNG })
    s = event(s, { type: 'error', kind: 'aborted', message: 'Stopped.' })
    expect(s.messages.at(-1)?.image).toBe(PNG)
  })

  it('ignores an image with no open turn', () => {
    expect(event(initialState, { type: 'image', dataUrl: PNG }).messages).toEqual([])
  })
})

describe('agent steps', () => {
  it('appends new steps and updates a step by id', () => {
    let s = send(initialState, 'do it')
    s = event(s, { type: 'step', id: 'a', label: 'Reading the page', status: 'running' })
    s = event(s, { type: 'step', id: 'a', label: 'Reading the page', status: 'done' })
    s = event(s, { type: 'step', id: 'b', label: 'Clicking "Buy"', status: 'running' })
    expect(s.messages.at(-1)?.steps).toEqual([
      { id: 'a', label: 'Reading the page', status: 'done' },
      { id: 'b', label: 'Clicking "Buy"', status: 'running' }
    ])
  })

  it('keeps steps when the answer streams in and settles', () => {
    let s = event(send(initialState), { type: 'step', id: 'a', label: 'x', status: 'done' })
    s = event(event(s, delta('Done.')), { type: 'done' })
    expect(s.messages.at(-1)).toMatchObject({ content: 'Done.', steps: [{ id: 'a' }] })
  })

  it('ignores a step with no open turn', () => {
    expect(
      event(initialState, { type: 'step', id: 'a', label: 'x', status: 'done' }).messages
    ).toEqual([])
  })
})

describe('reasoning', () => {
  const think = (reasoning: string): ChatEvent => ({ type: 'delta', content: '', reasoning })

  it('keeps reasoning that arrives before the answer', () => {
    let s = event(event(send(initialState), think('Let me ')), think('see.'))
    expect(s.messages.at(-1)).toMatchObject({
      content: '',
      reasoning: 'Let me see.',
      streaming: true
    })
    s = event(event(s, delta('Answer.')), { type: 'done' })
    expect(s.messages.at(-1)).toMatchObject({
      content: 'Answer.',
      reasoning: 'Let me see.',
      streaming: false
    })
  })

  it('ignores a frame with neither content nor reasoning', () => {
    const s = send(initialState)
    expect(event(s, { type: 'delta', content: '', reasoning: '' })).toBe(s)
  })

  it('does not send reasoning back to the model', () => {
    const s = event(event(event(send(initialState, 'q'), think('hmm')), delta('a')), {
      type: 'done'
    })
    expect(historyFor(s)).toEqual([
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'a' }
    ])
  })
})

describe('rewind: Edit and Resend act on the original message', () => {
  const chat: ChatState = {
    ...initialState,
    messages: [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'one' },
      { role: 'user', content: 'second' },
      { role: 'assistant', content: 'two' }
    ]
  }

  it('drops that message and everything after it, so it is asked again in place', () => {
    // Reported: Edit and Resend sent a new message at the end instead.
    expect(reduce(chat, { type: 'rewind', index: 0 }).messages).toEqual([])
    expect(reduce(chat, { type: 'rewind', index: 2 }).messages).toEqual(chat.messages.slice(0, 2))
  })

  it('does nothing while an answer streams, or for an answer or a missing index', () => {
    expect(reduce({ ...chat, busy: true }, { type: 'rewind', index: 2 })).toEqual({
      ...chat,
      busy: true
    })
    expect(reduce(chat, { type: 'rewind', index: 1 })).toBe(chat)
    expect(reduce(chat, { type: 'rewind', index: 9 })).toBe(chat)
  })
})

describe('a reopened chat shows what it showed', () => {
  it('stores and restores thinking, steps, timing and chips, but never sends them to the model', () => {
    // The desktop keeps these across a reload; the extension showed bare text.
    const s: ChatState = {
      ...initialState,
      messages: [
        { role: 'user', content: 'q', createdAt: 1, context: { page: true, image: false } },
        {
          role: 'assistant',
          content: 'a',
          reasoning: 'hm',
          createdAt: 2,
          generationMs: 30,
          metrics: { promptTokens: 3 },
          steps: [{ id: 's', label: 'Reading the page', status: 'done' }]
        }
      ]
    }
    const back = reduce(initialState, { type: 'restore', turns: transcriptFor(s) })
    expect(back.messages).toEqual(s.messages)
    expect(historyFor(s)).toEqual([
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'a' }
    ])
  })
})

describe('a stopped turn', () => {
  it('keeps what arrived, is not an error, and is marked stopped', () => {
    let s = event(send(initialState, 'q'), delta('partial answer'))
    s = event(s, { type: 'error', kind: 'aborted', message: 'Stopped.' })
    const last = s.messages.at(-1)
    expect(s.busy).toBe(false)
    expect(last).toMatchObject({ content: 'partial answer', stopped: true })
    expect(last?.error).toBeUndefined()
  })

  it('is still an error for anything but a stop', () => {
    let s = send(initialState, 'q')
    s = event(s, { type: 'error', kind: 'unreachable', message: 'Desktop is not running.' })
    expect(s.messages.at(-1)).toMatchObject({ error: 'Desktop is not running.' })
    expect(s.messages.at(-1)?.stopped).toBeUndefined()
  })

  it('stays stopped in the saved chat, and its partial answer is history', () => {
    let s = event(send(initialState, 'q'), delta('partial'))
    s = event(s, { type: 'error', kind: 'aborted', message: 'Stopped.' })
    expect(transcriptFor(s).at(-1)).toMatchObject({ content: 'partial', stopped: true })
    expect(historyFor(s).at(-1)).toEqual({ role: 'assistant', content: 'partial' })
    expect(
      reduce(initialState, { type: 'restore', turns: transcriptFor(s) }).messages.at(-1)
    ).toMatchObject({ stopped: true })
  })
})

describe("a desktop web task's row", () => {
  const task = { goal: 'find boots', status: 'running' as const, action: 'Typing', steps: [] }
  const frame = (label: string) => ({ image: 'data:image/jpeg;base64,/9j/2Q==', label })

  it('follows the task on the open turn, with each step screen in order', () => {
    let s = event(send(initialState, 'find boots'), { type: 'task', task })
    s = event(s, { type: 'taskFrame', frame: frame('Opened shop') })
    s = event(s, { type: 'taskFrame', frame: frame('Typed "boots"') })
    s = event(s, { type: 'task', task: { ...task, status: 'done', action: '' } })
    const last = s.messages.at(-1)
    expect(last?.task?.status).toBe('done')
    expect(last?.frames?.map((f) => f.label)).toEqual(['Opened shop', 'Typed "boots"'])
  })

  it("keeps Desktop's answer to guidance on the open turn's task", () => {
    let s = event(send(initialState, 'find boots'), { type: 'task', task })
    s = event(s, { type: 'taskGuidance', result: { accepted: true, reason: '' } })
    expect(s.messages.at(-1)?.guidance).toEqual({ accepted: true, reason: '' })
  })

  it('keeps the newest screens when a long task has many', () => {
    let s = send(initialState, 'q')
    for (let i = 0; i < MAX_FRAMES + 5; i++) {
      s = event(s, { type: 'taskFrame', frame: frame(`step ${i}`) })
    }
    expect(s.messages.at(-1)?.frames).toHaveLength(MAX_FRAMES)
    expect(s.messages.at(-1)?.frames?.at(-1)?.label).toBe(`step ${MAX_FRAMES + 4}`)
  })

  it('saves the row but never the screens of your pages', () => {
    let s = event(send(initialState, 'q'), { type: 'task', task })
    s = event(s, { type: 'taskFrame', frame: frame('Opened shop') })
    s = event(s, delta('Found Trail boots.'))
    s = event(s, { type: 'done' })
    const saved = transcriptFor(s).at(-1)
    expect(saved).toMatchObject({ task })
    expect(JSON.stringify(saved)).not.toContain('base64')
  })
})

describe('a suggested next step after an Agent run', () => {
  const settled = reduce(reduce(initialState, { type: 'send', prompt: 'find boots' }), {
    type: 'event',
    event: { type: 'done' }
  })

  it('is kept once the turn is over, and goes when anything is asked', () => {
    const offered = reduce(settled, {
      type: 'event',
      event: { type: 'suggest', text: 'Add Trail boots to the cart' }
    })
    expect(offered.suggestion).toBe('Add Trail boots to the cart')
    expect(reduce(offered, { type: 'send', prompt: 'next' }).suggestion).toBeUndefined()
    expect(reduce(offered, { type: 'again' }).suggestion).toBeUndefined()
  })

  it('is ignored while a turn is running', () => {
    const busy = reduce(initialState, { type: 'send', prompt: 'x' })
    expect(
      reduce(busy, { type: 'event', event: { type: 'suggest', text: 'Sort by price' } }).suggestion
    ).toBeUndefined()
  })
})

describe('queue hold and resume', () => {
  const drains = (state: ChatState, ready = true) =>
    canDrainQueue({ ...state, queue: [{ text: 'kept draft' }] }, ready, false)

  it('drains after natural completion', () => {
    expect(drains(event(send(initialState), { type: 'done' }))).toBe(true)
  })

  it.each(['desktop', 'stream-interrupted', 'unreachable'])(
    'holds after an error of kind %s',
    (kind) => {
      const state = event(send(initialState), { type: 'error', kind, message: 'Failed.' })
      expect(state.queueHold).toBe('failure')
      expect(drains(state)).toBe(false)
    }
  )

  it('holds after a disconnect, including while idle', () => {
    for (const before of [initialState, send(initialState)]) {
      const state = reduce(before, { type: 'disconnected' })
      expect(drains(state)).toBe(false)
      expect(drains(event(state, { type: 'done' }))).toBe(false)
    }
  })

  it('holds while Desktop is unreachable and keeps the hold when it returns', () => {
    const state = reduce(initialState, { type: 'queue', signal: 'unreachable' })
    expect(drains(state, false)).toBe(false)
    expect(drains(state)).toBe(false)
    expect(state.messages).toEqual(initialState.messages)
    expect(queueNeedsAction({ ...state, queue: [{}] })).toBe(true)
    expect(queueNeedsAction({ ...state, queue: [] })).toBe(false)
    expect(queueNeedsAction({ ...initialState, queue: [{}] })).toBe(false)
  })

  it('does not resume when an existing turn finishes after Desktop became unreachable', () => {
    const held = reduce(send(initialState), { type: 'queue', signal: 'unreachable' })
    expect(drains(event(held, { type: 'done' }))).toBe(false)
  })

  it('drains only after explicit resume', () => {
    const state = reduce(initialState, { type: 'queue', signal: 'error' })
    expect(drains(reduce(state, { type: 'queue', signal: 'resume' }))).toBe(true)
  })

  it('keeps the hold during a new send and resumes when that turn succeeds', () => {
    const held = reduce(initialState, { type: 'disconnected' })
    const sending = send(held, 'new message')
    expect(sending.queueHold).toBe('failure')
    expect(drains(sending)).toBe(false)
    expect(drains(event(sending, { type: 'done' }))).toBe(true)
    expect(drains(event(sending, { type: 'error', kind: 'desktop', message: 'Failed.' }))).toBe(
      false
    )
  })

  it('Stop keeps the queued drafts waiting, then a successful send resumes them', () => {
    const stopped = event(send(initialState), {
      type: 'error',
      kind: 'aborted',
      message: 'Stopped.'
    })
    expect(stopped.queueHold).toBe('stop')
    expect(stopped.messages.at(-1)?.stopped).toBe(true)
    expect(drains(stopped)).toBe(false)
    expect(drains(reduce(send(initialState), { type: 'queue', signal: 'stop' }))).toBe(false)
    expect(drains(event(send(stopped), { type: 'done' }))).toBe(true)
  })

  it('sends a message marked send now after the stop that send now caused', () => {
    const stopped = { ...initialState, queueHold: 'stop' as const }
    expect(canDrainQueue({ ...stopped, queue: [{ now: true }] }, true, false)).toBe(true)
    expect(canDrainQueue({ ...stopped, queue: [{}] }, true, false)).toBe(false)
    const failed = { ...initialState, queueHold: 'failure' as const }
    expect(canDrainQueue({ ...failed, queue: [{ now: true }] }, true, false)).toBe(false)
  })

  it('does not drain without readiness, while sending, or with no queued draft', () => {
    expect(drains(initialState, false)).toBe(false)
    expect(canDrainQueue({ ...initialState, queue: [{}] }, true, true)).toBe(false)
    expect(canDrainQueue({ ...initialState, queue: [] }, true, false)).toBe(false)
    expect(queueHoldAfter('failure', 'resume')).toBeUndefined()
    expect(queueHoldAfter('failure', 'send')).toBe('failure')
  })
})
