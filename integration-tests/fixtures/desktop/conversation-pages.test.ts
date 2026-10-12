import { describe, expect, it } from 'vitest'
import { conversationPage } from './conversation-pages'
import { createStubChats } from './stub-chats'
import { createStubLink } from './stub-link'
import { createMemoryStore } from './kv'
import { createDesktopConversations } from '../../../e2e/fixtures/desktop-conversations'
import type { DesktopConversation } from '../../../src/shared/desktop/link'

const rows: DesktopConversation[] = Array.from({ length: 110 }, (_, i) => ({
  id: `chat-${String(i).padStart(3, '0')}`,
  title: `Chat ${i}`,
  createdAt: 1,
  updatedAt: 2,
  origin: 'desktop',
  turns: [{ role: 'user', content: 'Hello Lisbon' }]
}))
describe('Desktop page stub shapes', () => {
  it('returns list pages with turns and search pages with summaries and no turns', () => {
    const list = conversationPage(rows, {})
    expect(list.conversations).toHaveLength(100)
    expect(list.conversations[0]).toHaveProperty('turns')
    expect(list.nextCursor).toBeTypeOf('string')
    const search = conversationPage(rows, { query: '  LISBON  ' })
    expect(search.conversations).toHaveLength(30)
    expect(search.conversations[0]).toEqual({
      id: 'chat-109',
      title: 'Chat 109',
      createdAt: 1,
      updatedAt: 2,
      origin: 'desktop',
      snippet: 'Hello Lisbon',
      turnCount: 1
    })
    expect(conversationPage(rows, { query: 'LISBON', limit: 50 }).conversations).toHaveLength(50)
    const next = conversationPage(rows, { query: 'LISBON', limit: 50, cursor: search.nextCursor! })
    expect(next.conversations[0]?.id).toBe('chat-079')
    expect(conversationPage(rows, { query: 'none' })).toEqual({ conversations: [] })
    expect(
      conversationPage(rows, { limit: 100, cursor: list.nextCursor! }).nextCursor
    ).toBeUndefined()
    expect(() =>
      conversationPage(rows, { query: 'different', cursor: search.nextCursor! })
    ).toThrow()
    for (const params of [
      { query: '' },
      { query: 'x'.repeat(501) },
      { query: 'x', limit: 51 },
      { limit: 101 },
      { limit: 0 }
    ])
      expect(() => conversationPage(rows, params)).toThrow('invalid')
  })
  it('implements the same pages in e2e and integration stores and keeps the bare list', async () => {
    const e2e = createDesktopConversations(rows)
    expect(await e2e.list()).toHaveLength(110)
    expect((await e2e.page({ limit: 1 })).conversations).toHaveLength(1)
    expect((await e2e.page({ query: 'lisbon' })).conversations).toHaveLength(30)
    const store = createMemoryStore()
    const chats = createStubChats(store, () => 10)
    expect(Array.isArray(await chats.list())).toBe(true)
    await chats.put(rows[0]!)
    expect((await chats.page({ query: 'lisbon' })).conversations[0]).toHaveProperty('snippet')
    const link = createStubLink(store, () => 10)
    await expect(link.conversationPage({ query: 'lisbon' })).rejects.toThrow()
    await link.pair()
    expect(Array.isArray(await link.listConversations())).toBe(true)
    expect(await link.conversationPage({ query: 'lisbon' })).toEqual(
      await chats.page({ query: 'lisbon' })
    )
  })
})
