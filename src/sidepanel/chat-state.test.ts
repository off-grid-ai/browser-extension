import { describe, expect, it } from 'vitest'
import { initialState, reduce, type ChatState } from './chat-state'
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
    // Reasoning-only frames carry no visible content and arrive per-token.
    const s = send(initialState)
    const after = event(s, delta(''))
    expect(after.messages).toEqual(s.messages)
  })

  it('drops a delta that arrives with no open turn', () => {
    // Inventing a turn here would put text on screen the user never asked for.
    const s = event(initialState, delta('unsolicited'))
    expect(s.messages).toEqual([])
  })

  it('drops a delta that arrives AFTER the turn already errored', () => {
    // The real race: cancel lands, the error renders, and one more in-flight frame arrives.
    let s = send(initialState)
    s = event(s, delta('partial'))
    s = event(s, { type: 'error', kind: 'aborted', message: 'Stopped.' })
    s = event(s, delta(' late token'))
    expect(s.messages.at(-1)?.content).toBe('partial')
    expect(s.messages.at(-1)?.error).toBe('Stopped.')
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
