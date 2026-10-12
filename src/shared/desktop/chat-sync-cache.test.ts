import { describe, expect, it } from 'vitest'
import { LIBRARY_KEY, MAX_CHATS } from '../chat/library'
import { ORIGINS_KEY } from './merge'
import { DELETE_CHAT_ERROR, migrateChatCache, type LibraryChange } from './chat-sync'
import { answer, fakeDesktop, library, question, setup } from './__tests__/chat-sync-fixtures'

describe('Desktop deletion, cache and titles', () => {
  it('deletes once on Desktop before removing the cache entry', async () => {
    const { mem, desk, sync } = setup({
      [LIBRARY_KEY]: library(
        { id: 'keep', turns: [question], at: 10 },
        { id: 'gone', turns: [question], at: 5 }
      )
    })
    const remove: LibraryChange = { kind: 'remove', id: 'gone' }
    const originalDelete = desk.link.deleteConversation
    desk.link.deleteConversation = async (id) => {
      expect(mem.library().chats.map((chat) => chat.id)).toContain('gone')
      await originalDelete(id)
    }
    expect((await sync.change(remove)).chats.map((chat) => chat.id)).toEqual(['keep'])
    expect(await sync.share(remove)).toBe(false)
    await sync.pull()
    expect(desk.deletes).toEqual(['gone'])
    expect(mem.raw()).toEqual({ [ORIGINS_KEY]: { keep: 'browser' } })
  })

  it('orders a delete after a pull already in progress so a stale list cannot restore it', async () => {
    const row = {
      ...library({ id: 'a', turns: [question], at: 10 }).chats[0]!,
      origin: 'desktop' as const
    }
    const { mem, desk, sync } = setup(
      { [LIBRARY_KEY]: library({ id: 'a', turns: [question], at: 10 }) },
      fakeDesktop([row])
    )
    let release!: () => void
    let reached!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const started = new Promise<void>((resolve) => (reached = resolve))
    desk.onList(async () => {
      reached()
      await held
    })
    const pulling = sync.pull()
    await started
    const deleting = sync.change({ kind: 'remove', id: 'a' })
    expect(mem.library().chats[0]?.id).toBe('a')
    release()
    await Promise.all([pulling, deleting])
    expect(mem.library().chats).toEqual([])
    expect(desk.deletes).toEqual(['a'])
  })

  it('reports a failed delete, keeps the chat and never replays it on pull', async () => {
    const row = {
      ...library({ id: 'a', turns: [question], at: 10 }).chats[0]!,
      origin: 'desktop' as const
    }
    const { mem, desk, sync } = setup(
      { [LIBRARY_KEY]: library({ id: 'a', turns: [question], at: 10 }) },
      fakeDesktop([row])
    )
    desk.link.deleteConversation = async (id) => {
      desk.deletes.push(id)
      throw new Error('offline')
    }
    await expect(sync.change({ kind: 'remove', id: 'a' })).rejects.toThrow(DELETE_CHAT_ERROR)
    expect(mem.library().chats[0]?.id).toBe('a')
    await sync.pull()
    expect(mem.library().chats[0]?.id).toBe('a')
    expect(desk.deletes).toEqual(['a'])
    expect(mem.raw()).toEqual({ [ORIGINS_KEY]: { a: 'desktop' } })
  })

  it('drops the legacy storage record containing hidden chats and queued deletes on load', async () => {
    const legacyKey = 'offgrid.chat-deleted.v1'
    const { mem, desk, sync } = setup(
      {
        [legacyKey]: { hidden: ['a'], pending: ['a'] },
        unrelated: 'keep'
      },
      fakeDesktop([
        { ...library({ id: 'a', turns: [question], at: 10 }).chats[0]!, origin: 'desktop' }
      ])
    )
    await migrateChatCache(mem.store)
    expect(mem.raw()).toEqual({ unrelated: 'keep' })
    await sync.pull()
    expect(mem.library().chats[0]?.id).toBe('a')
    expect(desk.deletes).toEqual([])
  })

  it('migrates on an unpaired pull and on a cache change', async () => {
    const legacyKey = 'offgrid.chat-deleted.v1'
    const { mem, sync } = setup(
      { [legacyKey]: { hidden: ['a'], pending: ['a'] } },
      fakeDesktop([], false)
    )
    await sync.pull()
    expect(mem.raw()).toEqual({})
    await mem.store.set({ [legacyKey]: { hidden: ['b'], pending: ['b'] } })
    await sync.change({ kind: 'clear' })
    expect(mem.raw()).toEqual({})
  })

  it('clears only the browser cache and a following pull restores Desktop chats', async () => {
    const row = {
      ...library({ id: 'a', turns: [question], at: 10 }).chats[0]!,
      origin: 'desktop' as const
    }
    const { mem, desk, sync } = setup(
      { [LIBRARY_KEY]: library({ id: 'a', turns: [question], at: 10 }) },
      fakeDesktop([row])
    )
    const clear: LibraryChange = { kind: 'clear' }
    expect((await sync.change(clear)).chats).toEqual([])
    expect(await sync.share(clear)).toBe(false)
    expect(mem.library().chats).toEqual([])
    expect(desk.deletes).toEqual([])
    expect(desk.puts).toEqual([])
    expect((await sync.pull()).library.chats[0]?.id).toBe('a')
    expect(desk.deletes).toEqual([])
  })

  it('replaces a draft label with the exact Desktop title and keeps it on later saves', async () => {
    const title = '  Raw title\nwith spacing ' + 'x'.repeat(60)
    const row = {
      ...library({ id: 'a', turns: [question], at: 10 }).chats[0]!,
      title,
      origin: 'desktop' as const
    }
    const { sync } = setup({}, fakeDesktop([row]))
    const save: LibraryChange = { kind: 'save', id: 'a', turns: [question], at: 1 }
    expect((await sync.change(save)).chats[0]?.title).toBe('New chat')
    expect((await sync.pull()).library.chats[0]?.title).toBe(title)
    expect(
      (await sync.change({ ...save, turns: [question, answer], at: 20 })).chats[0]?.title
    ).toBe(title)
  })

  it('evicts cache entries at the cap without deleting or hiding Desktop chats', async () => {
    const rows = Array.from({ length: MAX_CHATS + 1 }, (_, i) => ({
      ...library({ id: String(i), turns: [question], at: i }).chats[0]!,
      origin: 'desktop' as const
    }))
    const { mem, desk, sync } = setup({}, fakeDesktop(rows))
    expect((await sync.pull()).library.chats).toHaveLength(MAX_CHATS)
    expect(mem.library().chats.some((chat) => chat.id === '0')).toBe(false)
    expect(desk.deletes).toEqual([])
    expect(desk.puts).toEqual([])
    rows[0] = { ...rows[0]!, updatedAt: MAX_CHATS + 10 }
    expect((await sync.pull()).library.chats[0]?.id).toBe('0')
  })
})
