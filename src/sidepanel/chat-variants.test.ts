import { describe, expect, it } from 'vitest'
import type { ChatEvent } from '@shared/messaging/port'
import {
  historyFor,
  initialState,
  promptFor,
  reduce,
  transcriptFor,
  type ChatState
} from './chat-state'

const ev = (event: ChatEvent, at?: number) => ({
  type: 'event' as const,
  event,
  ...(at === undefined ? {} : { at })
})

function answered(prompt: string, answer: string): ChatState {
  let s = reduce(initialState, { type: 'send', prompt, at: 0 })
  s = reduce(s, ev({ type: 'delta', content: answer, reasoning: '' }))
  return reduce(s, ev({ type: 'done' }, 10))
}

function regenerate(s: ChatState, answer: string): ChatState {
  let next = reduce(s, { type: 'again', at: 20 })
  next = reduce(next, ev({ type: 'delta', content: answer, reasoning: '' }))
  return reduce(next, ev({ type: 'done' }, 30))
}

describe('answer versions', () => {
  it('keeps each Desktop branch identity and drops replies derived from another version', () => {
    let state = reduce(initialState, { type: 'send', prompt: 'Question' })
    state = reduce(state, ev({ type: 'identity', conversationId: 'original-chat' }))
    state = reduce(state, ev({ type: 'delta', content: 'First', reasoning: '' }))
    state = reduce(state, ev({ type: 'done' }))
    state = reduce(state, { type: 'again' })
    state = reduce(state, ev({ type: 'identity', conversationId: 'regenerated-chat' }))
    state = reduce(state, ev({ type: 'delta', content: 'Second', reasoning: '' }))
    state = reduce(state, ev({ type: 'done' }))
    expect(state.messages[1]?.variants?.map((version) => version.desktopConversationId)).toEqual([
      'original-chat',
      'regenerated-chat'
    ])
    state = reduce(state, { type: 'send', prompt: 'A later question' })
    state = reduce(state, ev({ type: 'delta', content: 'A later answer', reasoning: '' }))
    state = reduce(state, ev({ type: 'done' }))
    const selected = reduce(state, { type: 'show', index: 1, version: 0 })
    expect(selected.messages.map((message) => message.content)).toEqual(['Question', 'First'])
    expect(selected.messages[1]?.desktopConversationId).toBe('original-chat')
    expect(state.messages).toHaveLength(4)
  })

  it('records Desktop identity on a resumed answer before it becomes a version', () => {
    let state = reduce(
      initialState,
      ev({ type: 'resume', conversationId: 'resumed-chat', prompt: 'Question', history: [] })
    )
    state = reduce(state, ev({ type: 'delta', content: 'Answer', reasoning: '' }))
    state = reduce(state, ev({ type: 'done' }))
    state = reduce(state, { type: 'again' })
    expect(state.messages[1]?.variants?.[0]?.desktopConversationId).toBe('resumed-chat')
  })

  it('keeps the earlier answer when regenerating and shows the new one', () => {
    const s = regenerate(answered('Hi', 'First'), 'Second')
    const last = s.messages.at(-1)
    expect(s.messages).toHaveLength(2)
    expect(last).toMatchObject({ content: 'Second', variantIndex: 1, generationMs: 10 })
    expect(last?.variants?.map((v) => v.content)).toEqual(['First', 'Second'])
    expect(last?.variants?.[0]).not.toHaveProperty('variants')
  })

  it('streams the new version without losing the old ones', () => {
    const s = reduce(answered('Hi', 'First'), { type: 'again', at: 20 })
    expect(s.busy).toBe(true)
    expect(s.messages.at(-1)).toMatchObject({ content: '', streaming: true, variantIndex: 1 })
    expect(s.messages.at(-1)?.variants).toHaveLength(1)
  })

  it('steps between versions; the shown one is what the model and the save see', () => {
    let s = regenerate(regenerate(answered('Hi', 'First'), 'Second'), 'Third')
    expect(s.messages.at(-1)?.variants).toHaveLength(3)
    s = reduce(s, { type: 'show', index: 1, version: 0 })
    expect(s.messages.at(-1)).toMatchObject({ content: 'First', variantIndex: 0 })
    expect(historyFor(s).at(-1)?.content).toBe('First')
    expect(transcriptFor(s).at(-1)?.content).toBe('First')
    // Regenerating from an older version still keeps all three.
    s = regenerate(s, 'Fourth')
    expect(s.messages.at(-1)?.variants?.map((v) => v.content)).toEqual([
      'First',
      'Second',
      'Third',
      'Fourth'
    ])
  })

  it('records a version that failed, so its error can be seen again', () => {
    let s = reduce(answered('Hi', 'First'), { type: 'again', at: 20 })
    s = reduce(s, ev({ type: 'error', kind: 'network', message: 'Lost it' }))
    expect(s.messages.at(-1)?.variants?.at(-1)).toMatchObject({ error: 'Lost it' })
    s = reduce(reduce(answered('Hi', 'First'), { type: 'again' }), { type: 'disconnected' })
    expect(s.messages.at(-1)?.variants).toHaveLength(2)
  })

  it('ignores a switch while busy, out of range, or on an answer with one version', () => {
    const one = answered('Hi', 'First')
    expect(reduce(one, { type: 'show', index: 1, version: 0 })).toEqual(one)
    const two = regenerate(one, 'Second')
    expect(reduce(two, { type: 'show', index: 1, version: 5 })).toEqual(two)
    const busy = reduce(two, { type: 'send', prompt: 'next' })
    expect(reduce(busy, { type: 'show', index: 1, version: 0 })).toEqual(busy)
    expect(reduce(busy, { type: 'again' })).toEqual(busy)
    expect(reduce(initialState, { type: 'again' })).toEqual(initialState)
  })
})

describe('Regenerate on any answer, as the desktop allows', () => {
  const chat = {
    ...initialState,
    messages: [
      { role: 'user' as const, content: 'first' },
      { role: 'assistant' as const, content: 'one' },
      { role: 'user' as const, content: 'second' },
      { role: 'assistant' as const, content: 'two' }
    ]
  }

  it('asks an earlier answer again as a new version and drops what came after it', () => {
    const next = reduce(chat, { type: 'again', at: 5, index: 1 })
    expect(next.messages.map((m) => m.content)).toEqual(['first', ''])
    expect(next.messages[1]).toMatchObject({ streaming: true, variantIndex: 1 })
    expect(next.busy).toBe(true)
    // The conversation the model sees ends before that answer's question.
    expect(reduce(chat, { type: 'retract', index: 1 }).messages).toEqual([])
    expect(promptFor(chat, 1)).toBe('first')
    expect(promptFor(chat, 3)).toBe('second')
  })

  it('regenerates a failed answer too', () => {
    const failed = {
      ...chat,
      messages: [
        { role: 'user' as const, content: 'q' },
        { role: 'assistant' as const, content: '', error: 'The model stopped.' }
      ]
    }
    expect(reduce(failed, { type: 'again', at: 1, index: 1 }).messages[1]).toMatchObject({
      streaming: true
    })
  })

  it('ignores an index that is not an answer', () => {
    expect(reduce(chat, { type: 'again', index: 0 })).toBe(chat)
    expect(promptFor(chat, 0)).toBeNull()
  })
})
