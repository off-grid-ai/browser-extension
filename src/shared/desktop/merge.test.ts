import { describe, expect, it } from 'vitest'
import {
  EMPTY_LIBRARY,
  MAX_CHATS,
  MAX_LIBRARY_CHARS,
  type ChatLibrary,
  type StoredChat
} from '../chat/library'
import { MAX_STORED_CHARS, MAX_STORED_TURNS, type PersistedTurn } from '../chat/persisted'
import type { DesktopConversation } from './link'
import {
  capChats,
  chatsToPush,
  deletedOnDesktop,
  isConversationOrigin,
  mergeLibrary,
  parseConversation,
  parseDeleted,
  planSync,
  rememberDeleted,
  toDesktopConversation,
  trimTurns,
  withoutDeleted,
  type DeletedChats
} from './merge'

const turns: PersistedTurn[] = [
  { role: 'user', content: 'q' },
  { role: 'assistant', content: 'a' }
]

const chat = (id: string, updatedAt: number, title = id): StoredChat => ({
  id,
  title,
  createdAt: 1,
  updatedAt,
  turns
})

const remote = (
  id: string,
  updatedAt: number,
  over: Partial<DesktopConversation> = {}
): DesktopConversation => ({ ...chat(id, updatedAt), origin: 'desktop', ...over })

const lib = (...chats: StoredChat[]): ChatLibrary => ({ version: 2, chats })

describe('mergeLibrary', () => {
  it('includes remote-only chats with their origin and local-only chats as browser', () => {
    const { library, origins } = mergeLibrary(lib(chat('local', 10)), [
      remote('desk', 20),
      remote('phone', 5, { origin: 'mobile' })
    ])
    expect(library.chats.map((c) => c.id)).toEqual(['desk', 'local', 'phone'])
    expect(origins).toEqual({ desk: 'desktop', local: 'browser', phone: 'mobile' })
    // The origin field does not leak into the library's StoredChat shape.
    expect(library.chats[0]).not.toHaveProperty('origin')
  })

  it('takes the remote copy when it is newer', () => {
    const { library, origins } = mergeLibrary(lib(chat('x', 10, 'old title')), [
      remote('x', 20, { title: 'new title', origin: 'browser' })
    ])
    expect(library.chats).toEqual([{ ...chat('x', 20, 'new title') }])
    expect(origins.x).toBe('browser')
  })

  it('keeps the local copy when it is newer or tied, but reports the remote origin', () => {
    for (const remoteAt of [5, 10]) {
      const { library, origins } = mergeLibrary(lib(chat('x', 10, 'mine')), [
        remote('x', remoteAt, { title: 'theirs' })
      ])
      expect(library.chats[0]?.title).toBe('mine')
      expect(origins.x).toBe('desktop')
    }
  })

  it('drops malformed remote conversations', () => {
    const bad = [
      remote('a', 1, { origin: 'fax' as never }),
      { ...remote('b', 1), turns: [{ role: 'system', content: 'x' }] },
      { ...remote('', 1) },
      null
    ] as unknown as DesktopConversation[]
    const { library, origins } = mergeLibrary(EMPTY_LIBRARY, bad)
    expect(library.chats).toEqual([])
    expect(origins).toEqual({})
  })

  it('trims remote turns to the library limits', () => {
    const many = Array.from({ length: MAX_STORED_TURNS + 5 }, (_, i): PersistedTurn => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: i === MAX_STORED_TURNS + 4 ? 'x'.repeat(MAX_STORED_CHARS + 10) : `t${i}`
    }))
    const { library } = mergeLibrary(EMPTY_LIBRARY, [remote('x', 1, { turns: many })])
    const kept = library.chats[0]?.turns ?? []
    expect(kept).toHaveLength(MAX_STORED_TURNS)
    expect(kept[0]?.content).toBe('t5')
    expect(kept.at(-1)?.content).toHaveLength(MAX_STORED_CHARS)
  })

  it('keeps the library caps, dropping the oldest', () => {
    const remotes = Array.from({ length: MAX_CHATS + 3 }, (_, i) => remote(`r${i}`, i + 1))
    const { library, origins } = mergeLibrary(lib(chat('local', 0)), remotes)
    expect(library.chats).toHaveLength(MAX_CHATS)
    expect(library.chats[0]?.id).toBe(`r${MAX_CHATS + 2}`)
    expect(origins).not.toHaveProperty('local')
    expect(Object.keys(origins)).toHaveLength(MAX_CHATS)
  })

  it('does not modify its inputs', () => {
    const local = lib(chat('x', 1))
    const remotes = [remote('x', 2), remote('y', 3)]
    const before = JSON.stringify([local, remotes])
    mergeLibrary(local, remotes)
    expect(JSON.stringify([local, remotes])).toBe(before)
  })
})

describe('chatsToPush', () => {
  it('sends chats the desktop lacks or holds an older copy of', () => {
    const local = lib(
      chat('only-here', 5),
      chat('newer-here', 9),
      chat('same', 4),
      chat('older', 2)
    )
    const theirs = [remote('newer-here', 3), remote('same', 4), remote('older', 8)]
    expect(chatsToPush(local, theirs).map((c) => c.id)).toEqual(['only-here', 'newer-here'])
  })

  it('sends everything to an empty desktop and ignores malformed remote entries', () => {
    const local = lib(chat('a', 1), chat('b', 2))
    const junk = [{ id: 'a' } as unknown as DesktopConversation]
    expect(chatsToPush(local, junk).map((c) => c.id)).toEqual(['a', 'b'])
    expect(chatsToPush(lib(), [remote('x', 1)])).toEqual([])
  })
})

describe('planSync', () => {
  it('keeps a chat deleted while the desktop list was on its way out of everything', () => {
    // The panel read the library, then the chat was deleted before the desktop answered.
    const local = lib(chat('gone', 9), chat('kept', 2))
    const theirs = [remote('gone', 3), remote('kept', 1)]
    const deleted = rememberDeleted(parseDeleted(undefined), ['gone'], true)
    const plan = planSync(local, theirs, { deleted })
    expect(plan.library.chats.map((c) => c.id)).toEqual(['kept'])
    expect(plan.push.map((c) => c.id)).toEqual(['kept'])
  })
})

describe('capChats', () => {
  it('stops at the character budget but always keeps the newest', () => {
    const big = (id: string): { id: string; turns: PersistedTurn[] } => ({
      id,
      turns: [{ role: 'user', content: 'x'.repeat(MAX_LIBRARY_CHARS) }]
    })
    expect(capChats([big('a'), big('b')]).map((c) => c.id)).toEqual(['a'])
    const withImage = {
      id: 'img',
      turns: [{ role: 'assistant' as const, content: '', image: 'data:image/png;base64,AA==' }]
    }
    expect(capChats([withImage])).toHaveLength(1)
  })
})

describe('conversions', () => {
  it('toDesktopConversation round-trips through parseConversation', () => {
    const c = toDesktopConversation(chat('x', 3), 'browser')
    expect(c).toEqual({ ...chat('x', 3), origin: 'browser' })
    expect(parseConversation(c)).toEqual(c)
  })

  it('parseConversation rejects non-objects and bad origins', () => {
    expect(parseConversation(null)).toBeNull()
    expect(parseConversation('x')).toBeNull()
    expect(parseConversation({ ...chat('x', 1) })).toBeNull()
  })

  it('isConversationOrigin', () => {
    expect(['browser', 'desktop', 'mobile'].every(isConversationOrigin)).toBe(true)
    expect(isConversationOrigin('watch')).toBe(false)
  })

  it('trimTurns leaves short turns alone', () => {
    expect(trimTurns(turns)).toEqual(turns)
  })
})

describe('toDesktopConversation sends the desktop text, not the display details', () => {
  it('keeps role, content and image only', () => {
    const chat = {
      id: 'c',
      title: 't',
      createdAt: 1,
      updatedAt: 2,
      turns: [
        {
          role: 'user' as const,
          content: 'q',
          createdAt: 1,
          context: { page: true, image: false }
        },
        { role: 'assistant' as const, content: 'a', reasoning: 'hm', generationMs: 5 }
      ]
    }
    expect(toDesktopConversation(chat, 'browser').turns).toEqual([
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'a' }
    ])
  })
})

describe('deleted chats (audit row 11)', () => {
  const none = parseDeleted(undefined)
  // What storage.local hands back: the record goes through structured clone, as JSON does here.
  const stored = (d: DeletedChats): DeletedChats => parseDeleted(JSON.parse(JSON.stringify(d)))
  // One sync pass as the worker runs it: drop deleted chats from the desktop's list, then merge.
  const sync = (local: ChatLibrary, desktop: DesktopConversation[], d: DeletedChats) =>
    mergeLibrary(local, withoutDeleted(desktop, d)).library.chats.map((c) => c.id)

  it('a chat deleted here does not come back when the desktop still lists it', () => {
    const desktop = [remote('kept', 5), remote('gone', 9)]
    expect(sync(lib(chat('kept', 5)), desktop, none)).toEqual(['gone', 'kept'])

    const d = stored(rememberDeleted(none, ['gone'], true))
    expect(sync(lib(chat('kept', 5)), desktop, d)).toEqual(['kept'])
    // Nor is it pushed back up: the local library no longer holds it.
    expect(chatsToPush(lib(chat('kept', 5)), withoutDeleted(desktop, d))).toEqual([])
  })

  it('a delete made while unpaired waits for the next connection, then clears', () => {
    let d = stored(rememberDeleted(none, ['offline-1'], true))
    d = stored(rememberDeleted(d, ['offline-2'], true))
    expect(d.pending).toEqual(['offline-2', 'offline-1'])

    // Next connection: one delete reaches the desktop, the other fails and stays queued.
    d = stored(deletedOnDesktop(d, ['offline-1']))
    expect(d.pending).toEqual(['offline-2'])
    // Still hidden after the desktop confirms, so a stale list cannot restore either one.
    expect(d.hidden).toEqual(['offline-2', 'offline-1'])
    expect(sync(EMPTY_LIBRARY, [remote('offline-1', 1), remote('offline-2', 2)], d)).toEqual([])

    d = stored(deletedOnDesktop(d, ['offline-2']))
    expect(d.pending).toEqual([])
  })

  it('delete all hides chats here without queuing them for the desktop', () => {
    const d = rememberDeleted(none, ['a', 'b'], false)
    expect(d).toEqual({ hidden: ['a', 'b'], pending: [] })
    expect(sync(EMPTY_LIBRARY, [remote('a', 1), remote('b', 2), remote('c', 3)], d)).toEqual(['c'])
  })

  it('deleting the same chat twice records it once, newest first', () => {
    let d = rememberDeleted(none, ['a'], true)
    d = rememberDeleted(d, ['b'], true)
    d = rememberDeleted(d, ['a'], true)
    expect(d).toEqual({ hidden: ['a', 'b'], pending: ['a', 'b'] })
  })

  it('keeps the newest thousand deletes', () => {
    let d = none
    for (let i = 0; i < 1005; i++) {
      d = rememberDeleted(d, [`c${i}`], true)
    }
    expect(d.hidden).toHaveLength(1000)
    expect(d.hidden[0]).toBe('c1004')
    expect(d.hidden).not.toContain('c4')
    expect(d.pending).toHaveLength(1000)
  })

  it('reads a missing or damaged record as nothing deleted', () => {
    expect(parseDeleted(undefined)).toEqual({ hidden: [], pending: [] })
    expect(parseDeleted('junk')).toEqual({ hidden: [], pending: [] })
    expect(parseDeleted({ hidden: ['a', 2, null], pending: 'b' })).toEqual({
      hidden: ['a'],
      pending: []
    })
  })

  it('leaves desktop entries without a string id to the merge to judge', () => {
    const d = rememberDeleted(none, ['1'], true)
    const odd = [{ id: 1 }, { title: 'no id' }] as unknown as DesktopConversation[]
    expect(withoutDeleted(odd, d)).toEqual(odd)
  })

  it('does not modify its inputs', () => {
    const d = rememberDeleted(none, ['a'], true)
    const snapshot = JSON.stringify(d)
    rememberDeleted(d, ['b'], true)
    deletedOnDesktop(d, ['a'])
    expect(JSON.stringify(d)).toBe(snapshot)
  })
})
