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
  isConversationOrigin,
  mergeLibrary,
  parseConversation,
  toDesktopConversation,
  trimTurns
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
    expect(library.chats).toEqual([
      {
        ...chat('x', 20, 'new title'),
        turns: turns.map((t, desktopTurnIndex) => ({ ...t, desktopTurnIndex }))
      }
    ])
    expect(origins.x).toBe('browser')
  })

  it('uses Desktop content even when the local timestamp is newer or tied', () => {
    for (const remoteAt of [5, 10]) {
      const { library, origins } = mergeLibrary(lib(chat('x', 10, 'mine')), [
        remote('x', remoteAt, { title: 'theirs' })
      ])
      expect(library.chats[0]?.title).toBe('theirs')
      expect(origins.x).toBe('desktop')
    }
  })

  it("numbers a window of Desktop's latest turns from its stored turn count", () => {
    const { library } = mergeLibrary(EMPTY_LIBRARY, [remote('long', 20, { turnCount: 50 })])
    expect(library.chats[0]?.turns.map((t) => t.desktopTurnIndex)).toEqual([48, 49])
  })

  it("keeps a long chat's browser-only details on the same Desktop turn", () => {
    const local: StoredChat = {
      ...chat('long', 10),
      turns: [
        { role: 'user', content: 'older', desktopTurnIndex: 47 },
        { role: 'user', content: 'q', desktopTurnIndex: 48 },
        { role: 'assistant', content: 'a', reasoning: 'thought', desktopTurnIndex: 49 }
      ]
    }
    const { library } = mergeLibrary(lib(local), [remote('long', 20, { turnCount: 50 })])
    expect(library.chats[0]?.turns).toEqual([
      { role: 'user', content: 'q', desktopTurnIndex: 48 },
      { role: 'assistant', content: 'a', reasoning: 'thought', desktopTurnIndex: 49 }
    ])
  })

  it('numbers from the start when Desktop sends no usable turn count', () => {
    const { library } = mergeLibrary(EMPTY_LIBRARY, [
      remote('a', 20),
      remote('b', 20, { turnCount: 1 })
    ])
    expect(library.chats.map((c) => c.turns.map((t) => t.desktopTurnIndex))).toEqual([
      [0, 1],
      [0, 1]
    ])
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
    expect(parseConversation(c)).toEqual({
      ...c,
      turns: turns.map((t, desktopTurnIndex) => ({ ...t, desktopTurnIndex }))
    })
  })

  it("parseConversation keeps Desktop's turn ids and versions, and drops bad ones", () => {
    const parsed = parseConversation({
      ...chat('x', 3),
      origin: 'desktop',
      turns: [
        { role: 'user', content: 'q', id: 'm-1' },
        { role: 'assistant', content: 'a', id: 'm-2', versions: { index: 1, count: 2 } },
        { role: 'user', content: 'q2', id: 'bad id!', versions: { index: 3, count: 2 } }
      ]
    })
    expect(parsed?.turns).toEqual([
      { role: 'user', content: 'q', desktopTurnIndex: 0, desktopId: 'm-1' },
      {
        role: 'assistant',
        content: 'a',
        desktopTurnIndex: 1,
        desktopId: 'm-2',
        desktopVersions: { index: 1, count: 2 }
      },
      { role: 'user', content: 'q2', desktopTurnIndex: 2 }
    ])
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
