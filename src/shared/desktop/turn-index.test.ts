import { describe, expect, it } from 'vitest'
import { MAX_HISTORY_TURNS, type ChatRead } from '../bridge/chat'
import { promptIndex } from './turn-index'
const read: ChatRead = {
  runId: 'run00001',
  conversationId: 'chat0001',
  prompt: 'new',
  cursor: 0,
  done: false,
  events: []
}
describe('read history indexes', () => {
  it('uses a short read window including empty rows', () => {
    expect(promptIndex({ ...read, history: [] })).toBe(0)
    expect(
      promptIndex({
        ...read,
        history: [
          { role: 'user', content: 'old' },
          { role: 'assistant', content: '' }
        ]
      })
    ).toBe(2)
    expect(promptIndex(read)).toBeUndefined()
  })
  it('requires indexed Desktop rows for a full window', () => {
    const full = {
      ...read,
      history: Array.from({ length: MAX_HISTORY_TURNS }, () => ({
        role: 'assistant' as const,
        content: ''
      }))
    }
    expect(promptIndex(full)).toBeUndefined()
    expect(
      promptIndex(full, [
        { role: 'assistant', content: '', desktopTurnIndex: 199 },
        { role: 'user', content: 'new', desktopTurnIndex: 200 },
        { role: 'assistant', content: 'answer', desktopTurnIndex: 201 }
      ])
    ).toBe(200)
    expect(
      promptIndex(full, [{ role: 'user', content: 'other', desktopTurnIndex: 200 }])
    ).toBeUndefined()
    expect(
      promptIndex(full, [
        { role: 'assistant', content: '', desktopTurnIndex: 199 },
        { role: 'user', content: 'new', desktopTurnIndex: 200 },
        { role: 'assistant', content: '', desktopTurnIndex: 201 },
        { role: 'user', content: 'new', desktopTurnIndex: 202 }
      ])
    ).toBeUndefined()
  })
})
