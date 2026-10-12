import { describe, expect, it } from 'vitest'
import { MAX_HISTORY_TURNS, MAX_PROMPT_CHARS, MAX_TURN_CHARS } from '@shared/bridge/chat'
import { parseConversation } from '@shared/desktop/merge'
import { fromPersisted, MAX_STORED_TURNS } from '@shared/chat/persisted'
import { branchPoint, LONG_PROMPT_COPY, promptTooLong, requestFor } from './chat-request'
import { historyFor, initialState, reduce, transcriptFor } from './chat-state'

const command = { prompt: 'new', model: 'model' }
describe('Desktop request contract', () => {
  it.each([
    { content: '', image: 'data:image/png;base64,AA==' },
    { content: 'Generation failed' },
    { content: '', stopped: true }
  ])('branches using stored rows after $content', (answer) => {
    const chat = parseConversation({
      id: 'desktop-chat',
      title: 'Chat',
      origin: 'desktop',
      createdAt: 1,
      updatedAt: 1,
      turns: [
        { role: 'user', content: 'first' },
        { role: 'assistant', ...answer },
        { role: 'user', content: 'edit me' },
        { role: 'assistant', content: 'answer' }
      ]
    })!
    const state = reduce(initialState, { type: 'restore', turns: chat.turns })
    expect(branchPoint(state, 2)).toEqual({ branch: true, branchFrom: 2 })
    expect(branchPoint(state, 3)).toEqual({ branch: true, branchFrom: 2 })
    expect(historyFor(state).length).toBe(answer.stopped ? 2 : 4)
    expect(
      fromPersisted({ version: 1, turns: transcriptFor(state) })?.at(-1)?.desktopTurnIndex
    ).toBe(3)
  })
  it('retains absolute indexes through cache trimming and a second parse', () => {
    const raw = {
      id: 'desktop-chat',
      title: 'Chat',
      origin: 'desktop',
      createdAt: 1,
      updatedAt: 1,
      turns: Array.from({ length: MAX_STORED_TURNS + 10 }, (_, i) => ({
        role: i % 2 ? 'assistant' : 'user',
        content: String(i)
      }))
    }
    const chat = parseConversation(parseConversation(raw))!
    const state = reduce(initialState, { type: 'restore', turns: chat.turns })
    expect(branchPoint(state, 0).branchFrom).toBe(10)
  })
  it('omits an unknown branch index', () => {
    const state = reduce(initialState, { type: 'send', prompt: 'unsaved' })
    expect(branchPoint(state, 1)).toEqual({ branch: true })
    expect(branchPoint(initialState, 0)).toEqual({ branch: true })
  })
  it('omits history for existing chats, including branches', () => {
    expect(
      requestFor({ ...command, branchFrom: 0, history: [{ role: 'user', content: 'old' }] }, true)
    ).toEqual({ ...command, branchFrom: 0 })
  })
  it('keeps newest initial turns and truncates each long turn', () => {
    const history = Array.from({ length: MAX_HISTORY_TURNS + 10 }, (_, i) => ({
      role: 'user' as const,
      content: i === MAX_HISTORY_TURNS + 9 ? 'x'.repeat(MAX_TURN_CHARS + 1) : String(i)
    }))
    const result = requestFor({ ...command, history }, false).history!
    expect(result).toHaveLength(MAX_HISTORY_TURNS)
    expect(result[0]?.content).toBe('10')
    expect(result.at(-1)?.content).toHaveLength(MAX_TURN_CHARS)
    expect(history.at(-1)?.content).toHaveLength(MAX_TURN_CHARS + 1)
    expect(requestFor(command, false).history).toEqual([])
  })
  it('blocks only prompts above the limit with plain copy', () => {
    expect(promptTooLong('x'.repeat(MAX_PROMPT_CHARS))).toBe(false)
    expect(promptTooLong('x'.repeat(MAX_PROMPT_CHARS + 1))).toBe(true)
    expect(LONG_PROMPT_COPY).toBe(
      'This message is too long to send. Shorten it to under 20,000 characters.'
    )
  })
  it('uses indexes from read resume and terminal Desktop events', () => {
    let state = reduce(initialState, {
      type: 'event',
      event: {
        type: 'resume',
        conversationId: 'desktop-chat',
        prompt: 'new',
        promptIndex: 180,
        history: [
          { role: 'user', content: 'old' },
          { role: 'assistant', content: '' }
        ]
      }
    })
    expect(branchPoint(state, 0).branchFrom).toBe(178)
    expect(branchPoint(state, 3).branchFrom).toBe(180)
    expect(state.messages[3]?.desktopTurnIndex).toBeUndefined()
    state = reduce(state, {
      type: 'event',
      event: { type: 'error', kind: 'aborted', message: 'Stopped.' }
    })
    expect(state.messages[3]?.desktopTurnIndex).toBe(181)
  })
})

it('does not give an unsaved failed regenerate answer a stored index', () => {
  let state = reduce(initialState, {
    type: 'restore',
    turns: [
      { role: 'user', content: 'original', desktopTurnIndex: 0 },
      { role: 'assistant', content: 'saved', desktopTurnIndex: 1 }
    ]
  })
  state = reduce(state, { type: 'again' })
  state = reduce(state, {
    type: 'event',
    event: { type: 'error', kind: 'desktop', message: 'Desktop is busy.' }
  })
  expect(state.messages[1]?.desktopTurnIndex).toBeUndefined()
})
