import { describe, expect, it, vi } from 'vitest'
import { createMemoryStore } from './kv'
import { DesktopLinkError, type DesktopConversation } from '../../../src/shared/desktop/link'
import {
  DEMO_CONVERSATION_ID,
  STUB_CHATS_KEY,
  createStubChats,
  demoConversation,
  parseStoredChats
} from './stub-chats'

const NOW = Date.UTC(2026, 9, 4, 12)

const conv = (id: string, updatedAt: number): DesktopConversation => ({
  id,
  title: `Chat ${id}`,
  createdAt: 1,
  updatedAt,
  origin: 'browser',
  turns: [{ role: 'user', content: `hello ${id}` }]
})

function setup(initial: Record<string, unknown> = {}) {
  const store = createMemoryStore(initial)
  const set = vi.spyOn(store, 'set')
  return { store, set, chats: createStubChats(store, () => NOW) }
}

describe('stub chats', () => {
  it('seeds one desktop-origin demo conversation on first run', async () => {
    const { chats, store } = setup()
    const list = await chats.list()
    expect(list).toEqual([demoConversation(NOW)])
    expect(list[0]).toMatchObject({
      id: DEMO_CONVERSATION_ID,
      origin: 'desktop',
      title: 'Trip notes (from desktop, demo)'
    })
    expect(await store.get(STUB_CHATS_KEY)).toEqual({ version: 1, conversations: list })
  })

  it('treats corrupt stored data as empty and does not re-seed', async () => {
    const { chats, set } = setup({ [STUB_CHATS_KEY]: { version: 9 } })
    expect(await chats.list()).toEqual([])
    expect(set).not.toHaveBeenCalled()
  })

  it('put keeps the list newest first and replaces by id', async () => {
    const { chats } = setup()
    await chats.put(conv('a', NOW + 2))
    await chats.put(conv('b', NOW + 1))
    await chats.put({ ...conv('a', NOW + 3), title: 'renamed' })
    const list = await chats.list()
    expect(list.map((c) => c.id)).toEqual(['a', 'b', DEMO_CONVERSATION_ID])
    expect(list[0]?.title).toBe('renamed')
  })

  it('put rejects an invalid conversation without writing', async () => {
    const { chats, set } = setup()
    await chats.list()
    set.mockClear()
    const bad = { ...conv('x', 1), origin: 'fax' } as unknown as DesktopConversation
    await expect(chats.put(bad)).rejects.toBeInstanceOf(DesktopLinkError)
    await expect(chats.put(bad)).rejects.toMatchObject({ code: 'invalid' })
    expect(set).not.toHaveBeenCalled()
    // The queue still works after a rejection.
    await chats.put(conv('ok', 5))
    expect((await chats.list()).map((c) => c.id)).toContain('ok')
  })

  it('remove deletes by id and skips the write for an unknown id', async () => {
    const { chats, set } = setup()
    await chats.put(conv('a', 5))
    set.mockClear()
    await chats.remove('missing')
    expect(set).not.toHaveBeenCalled()
    await chats.remove('a')
    expect((await chats.list()).map((c) => c.id)).toEqual([DEMO_CONVERSATION_ID])
  })

  it('keeps Desktop chats beyond the browser display cache and pages to the oldest', async () => {
    const { chats } = setup({ [STUB_CHATS_KEY]: { version: 1, conversations: [] } })
    for (let i = 0; i < 102; i += 1) {
      await chats.put(conv(`c${i}`, i + 1))
    }
    const list = await chats.list()
    expect(list).toHaveLength(102)
    expect(list.at(-1)?.id).toBe('c0')
    const first = await chats.page({ limit: 100 })
    const last = await chats.page({ limit: 100, cursor: first.nextCursor! })
    expect(last.conversations.map((c) => c.id)).toEqual(['c1', 'c0'])
    expect(last.nextCursor).toBeUndefined()
  })

  it('serialises overlapping puts', async () => {
    const { chats } = setup()
    await Promise.all([1, 2, 3].map((i) => chats.put(conv(`p${i}`, NOW + i))))
    expect((await chats.list()).map((c) => c.id)).toEqual(['p3', 'p2', 'p1', DEMO_CONVERSATION_ID])
  })
})

describe('parseStoredChats', () => {
  it('rejects bad records and drops bad or duplicate conversations', () => {
    for (const raw of [null, 'x', { version: 1 }, { version: 2, conversations: [] }]) {
      expect(parseStoredChats(raw)).toEqual([])
    }
    const a = conv('a', 1)
    const b = conv('b', 2)
    expect(
      parseStoredChats({ version: 1, conversations: [a, { ...a, title: 'dup' }, { id: 7 }, b] })
    ).toEqual(
      [b, a].map((c) => ({
        ...c,
        turns: c.turns.map((t, desktopTurnIndex) => ({ ...t, desktopTurnIndex }))
      }))
    )
  })
})
