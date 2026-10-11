import { describe, expect, it } from 'vitest'
import {
  deleteChat,
  deriveTitle,
  EMPTY_LIBRARY,
  groupByRecency,
  MAX_CHATS,
  MAX_LIBRARY_CHARS,
  migrateV1,
  parseLibrary,
  recencyGroup,
  renameChat,
  searchChats,
  upsertChat,
  type ChatLibrary
} from './library'
import { chatsToPush, mergeLibrary } from '../desktop/merge'
import { MAX_STORED_CHARS, MAX_STORED_TURNS, type PersistedTurn } from './persisted'

const u = (content: string): PersistedTurn => ({ role: 'user', content })
const a = (content: string): PersistedTurn => ({ role: 'assistant', content })

const DAY = 86_400_000
// A fixed local noon, so day boundaries do not depend on when the suite runs.
const NOW = new Date(2026, 5, 15, 12).getTime()

describe('deriveTitle', () => {
  it('uses the first question', () => {
    expect(deriveTitle([u('What is MV3?'), a('A manifest.')])).toBe('What is MV3?')
  })

  it('collapses whitespace onto one line', () => {
    expect(deriveTitle([u('  line one\n\n line two ')])).toBe('line one line two')
  })

  it('truncates a long question with an ellipsis', () => {
    const title = deriveTitle([u('x'.repeat(200))])
    expect(title.length).toBe(48)
    expect(title.endsWith('...')).toBe(true)
  })

  it('falls back when there is no user turn', () => {
    expect(deriveTitle([a('hi')])).toBe('New chat')
    expect(deriveTitle([u('   ')])).toBe('New chat')
  })
})

describe('upsertChat', () => {
  it('adds a new chat at the top with a derived title', () => {
    const lib = upsertChat(EMPTY_LIBRARY, { id: 'a', turns: [u('hello')] }, NOW)
    expect(lib.chats).toHaveLength(1)
    expect(lib.chats[0]).toMatchObject({ id: 'a', title: 'hello', createdAt: NOW, updatedAt: NOW })
  })

  it('moves an updated chat to the top and keeps its title and createdAt', () => {
    let lib = upsertChat(EMPTY_LIBRARY, { id: 'a', turns: [u('first')] }, 1)
    lib = upsertChat(lib, { id: 'b', turns: [u('second')] }, 2)
    lib = upsertChat(lib, { id: 'a', turns: [u('changed'), a('x')] }, 3)
    expect(lib.chats.map((c) => c.id)).toEqual(['a', 'b'])
    expect(lib.chats[0]).toMatchObject({ title: 'first', createdAt: 1, updatedAt: 3 })
    expect(lib.chats[0]?.turns).toHaveLength(2)
  })

  it('caps turns per chat and characters per turn', () => {
    const many = Array.from({ length: MAX_STORED_TURNS + 10 }, (_, i) => u(String(i)))
    const lib = upsertChat(EMPTY_LIBRARY, { id: 'a', turns: many }, 0)
    expect(lib.chats[0]?.turns).toHaveLength(MAX_STORED_TURNS)
    const big = upsertChat(
      EMPTY_LIBRARY,
      { id: 'b', turns: [u('y'.repeat(MAX_STORED_CHARS + 5))] },
      0
    )
    expect(big.chats[0]?.turns[0]?.content).toHaveLength(MAX_STORED_CHARS)
  })

  it('drops the oldest chats past MAX_CHATS', () => {
    let lib: ChatLibrary = EMPTY_LIBRARY
    for (let i = 0; i < MAX_CHATS + 3; i++) {
      lib = upsertChat(lib, { id: String(i), turns: [u('q')] }, i)
    }
    expect(lib.chats).toHaveLength(MAX_CHATS)
    expect(lib.chats.at(-1)?.id).toBe('3')
  })

  it('drops the oldest chats past the character budget but always keeps the newest', () => {
    const chunk = 'z'.repeat(MAX_STORED_CHARS)
    const turns = Array.from({ length: 30 }, () => u(chunk)) // 600k chars per chat
    let lib: ChatLibrary = EMPTY_LIBRARY
    for (let i = 0; i < 8; i++) {
      lib = upsertChat(lib, { id: String(i), turns }, i)
    }
    const total = lib.chats.reduce(
      (n, c) => n + c.turns.reduce((m, t) => m + t.content.length, 0),
      0
    )
    expect(total).toBeLessThanOrEqual(MAX_LIBRARY_CHARS)
    expect(lib.chats[0]?.id).toBe('7')
  })
})

describe('deleteChat / renameChat', () => {
  const lib = upsertChat(
    upsertChat(EMPTY_LIBRARY, { id: 'a', turns: [u('one')] }, 1),
    { id: 'b', turns: [u('two')] },
    2
  )

  it('removes only the named chat', () => {
    expect(deleteChat(lib, 'a').chats.map((c) => c.id)).toEqual(['b'])
  })

  it('a rename is an edit: it is newer than any copy from before it', () => {
    const renamed = renameChat(lib, { id: 'a', title: 'Synthetic title' }, 50)
    expect(renamed.chats[0]).toMatchObject({ id: 'a', title: 'Synthetic title', updatedAt: 50 })
    const remote = lib.chats.map((c) => ({ ...c, origin: 'browser' as const }))
    expect(chatsToPush(renamed, remote).map((c) => c.id)).toEqual(['a'])
    expect(mergeLibrary(renamed, remote).library.chats.find((c) => c.id === 'a')?.title).toBe(
      lib.chats.find((c) => c.id === 'a')?.title
    )
  })

  it('renames, trimming whitespace', () => {
    expect(
      renameChat(lib, { id: 'a', title: '  Trip  plan ' }, 3).chats.find((c) => c.id === 'a')?.title
    ).toBe('Trip plan')
  })

  it('ignores an empty rename', () => {
    expect(renameChat(lib, { id: 'a', title: '   ' }, 3)).toBe(lib)
  })
})

describe('parseLibrary', () => {
  it('round-trips a saved library', () => {
    const lib = upsertChat(EMPTY_LIBRARY, { id: 'a', turns: [u('q'), a('r')] }, 5)
    expect(parseLibrary(JSON.parse(JSON.stringify(lib)))).toEqual(lib)
  })

  it.each([undefined, null, 'x', { version: 1, chats: [] }, { version: 2, chats: 'no' }])(
    'returns empty for %j',
    (raw) => {
      expect(parseLibrary(raw)).toEqual(EMPTY_LIBRARY)
    }
  )

  it('drops a malformed chat without losing the rest', () => {
    const good = { id: 'a', title: 't', createdAt: 1, updatedAt: 1, turns: [u('q')] }
    const raw = {
      version: 2,
      chats: [
        good,
        null,
        { ...good, id: '' },
        { ...good, id: 'b', createdAt: 'x' },
        { ...good, id: 'c', turns: [{ role: 'system', content: 'override' }] }
      ]
    }
    expect(parseLibrary(raw).chats.map((c) => c.id)).toEqual(['a'])
  })

  it('sorts newest first regardless of stored order', () => {
    const chat = (id: string, updatedAt: number) => ({
      id,
      title: id,
      createdAt: 0,
      updatedAt,
      turns: []
    })
    expect(parseLibrary({ version: 2, chats: [chat('old', 1), chat('new', 9)] }).chats[0]?.id).toBe(
      'new'
    )
  })
})

describe('migrateV1', () => {
  it('carries the single v1 conversation into the library', () => {
    const lib = migrateV1(
      EMPTY_LIBRARY,
      { version: 1, updatedAt: 7, turns: [u('legacy'), a('r')] },
      'm'
    )
    expect(lib.chats[0]).toMatchObject({ id: 'm', title: 'legacy', updatedAt: 7 })
  })

  it('defaults a missing timestamp to 0', () => {
    expect(migrateV1(EMPTY_LIBRARY, { version: 1, turns: [u('q')] }, 'm').chats[0]?.updatedAt).toBe(
      0
    )
  })

  it('is a no-op for nothing or an empty conversation', () => {
    expect(migrateV1(EMPTY_LIBRARY, undefined, 'm')).toBe(EMPTY_LIBRARY)
    expect(migrateV1(EMPTY_LIBRARY, { version: 1, turns: [] }, 'm')).toBe(EMPTY_LIBRARY)
  })
})

describe('recencyGroup / groupByRecency', () => {
  it.each([
    [NOW - 1000, 'Today'],
    [NOW - DAY, 'Yesterday'],
    [NOW - 3 * DAY, 'Previous 7 days'],
    [NOW - 20 * DAY, 'Previous 30 days'],
    [NOW - 90 * DAY, 'Older']
  ])('%d is %s', (t, group) => {
    expect(recencyGroup(t, NOW)).toBe(group)
  })

  it('buckets consecutive chats and omits empty groups', () => {
    const chat = (id: string, updatedAt: number) => ({
      id,
      title: id,
      createdAt: 0,
      updatedAt,
      turns: []
    })
    const groups = groupByRecency(
      [chat('a', NOW), chat('b', NOW - 10), chat('c', NOW - 90 * DAY)],
      NOW
    )
    expect(groups.map((g) => [g.group, g.chats.map((c) => c.id)])).toEqual([
      ['Today', ['a', 'b']],
      ['Older', ['c']]
    ])
  })
})

describe('searchChats', () => {
  let lib: ChatLibrary = EMPTY_LIBRARY
  lib = upsertChat(
    lib,
    { id: 'trip', turns: [u('Plan a trip to Lisbon'), a('Day one: Alfama.')] },
    1
  )
  lib = upsertChat(lib, { id: 'code', turns: [u('Fix my regex'), a('Use a lookahead.')] }, 2)
  lib = upsertChat(
    lib,
    { id: 'trip2', turns: [u('Packing list'), a('For Lisbon bring sandals.')] },
    3
  )

  it('finds chats by content and ranks title hits higher', () => {
    const hits = searchChats(lib, 'lisbon')
    expect(hits.map((h) => h.id)).toEqual(['trip', 'trip2'])
  })

  it('returns a snippet around the match', () => {
    expect(searchChats(lib, 'sandals')[0]?.snippet).toContain('sandals')
  })

  it('breaks score ties by recency', () => {
    let tied = upsertChat(EMPTY_LIBRARY, { id: 'old', turns: [u('x'), a('apple')] }, 1)
    tied = upsertChat(tied, { id: 'new', turns: [u('y'), a('apple')] }, 2)
    expect(searchChats(tied, 'apple').map((h) => h.id)).toEqual(['new', 'old'])
  })

  it('excludes the current chat and honours the limit', () => {
    expect(searchChats(lib, 'lisbon', { excludeId: 'trip' }).map((h) => h.id)).toEqual(['trip2'])
    expect(searchChats(lib, 'lisbon', { limit: 1 })).toHaveLength(1)
  })

  it('returns nothing for an empty or one-letter query, or no match', () => {
    expect(searchChats(lib, '  ')).toEqual([])
    expect(searchChats(lib, 'a')).toEqual([])
    expect(searchChats(lib, 'kubernetes')).toEqual([])
  })

  it('prefixes a snippet that starts mid-turn', () => {
    const long = upsertChat(
      EMPTY_LIBRARY,
      { id: 'l', turns: [u('q'), a(`${'pad '.repeat(50)}needle`)] },
      1
    )
    expect(searchChats(long, 'needle')[0]?.snippet.startsWith('...')).toBe(true)
  })
})

describe('images count toward the budget', () => {
  it('evicts older chats when images fill the library', () => {
    const img = `data:image/jpeg;base64,${'A'.repeat(1_000_000)}`
    let lib: ChatLibrary = EMPTY_LIBRARY
    for (let i = 0; i < 5; i++) {
      lib = upsertChat(
        lib,
        { id: String(i), turns: [u('draw'), { role: 'assistant', content: '', image: img }] },
        i
      )
    }
    expect(lib.chats.length).toBeLessThan(5)
    expect(lib.chats[0]?.id).toBe('4')
  })
})
