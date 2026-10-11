import { describe, expect, it } from 'vitest'
import { parseItem } from '../vault/items'
import type { VaultItem } from '../vault/protocol'
import { cryptoRandom } from '../../../integration-tests/fixtures/vault/random'
import { strength } from '../../../integration-tests/fixtures/vault/strength'
import { createMemoryStore } from './kv'
import {
  EMPTY_VAULT_DATA,
  STUB_VAULT_KEY,
  demoItems,
  filterEntries,
  isLoginEntry,
  loadVault,
  parseVaultData,
  seedEntries,
  subtitleFor,
  toMatch,
  toSummary,
  type StubEntry
} from './stub-vault-data'

const NOW = Date.UTC(2026, 9, 4)
const seed = { now: NOW, newId: (): string => crypto.randomUUID(), rng: cryptoRandom }

const note: VaultItem = { kind: 'note', title: 'N', body: 'secret body' }
const entry = (uuid: string, item: VaultItem): StubEntry => ({ uuid, updatedAt: NOW, item })

describe('demo seed', () => {
  it('is synthetic, valid, and marked (demo)', () => {
    const items = demoItems(NOW, cryptoRandom)
    expect(items.map((i) => i.kind).sort()).toEqual([
      'card',
      'identity',
      'login',
      'login',
      'login',
      'login',
      'note'
    ])
    for (const item of items) {
      expect(parseItem(item)).toEqual(item)
      expect(item.title).toContain('(demo)')
    }
    const text = JSON.stringify(items)
    // Every email-like value is on a reserved test domain.
    const emails = items.flatMap((i) =>
      i.kind === 'login' ? [i.username] : i.kind === 'identity' ? [i.email] : []
    )
    for (const email of emails.filter((e) => e.includes('@'))) {
      expect(email).toMatch(/@[\w.-]+\.test$/)
    }
    expect(text).toContain('4111111111111111')
  })

  it('generates strong passwords for the main demo logins', () => {
    const items = demoItems(NOW, cryptoRandom)
    const gh = items.find((i) => i.title === 'GitHub (demo)')
    expect(gh?.kind === 'login' && strength(gh.password).score).toBeGreaterThanOrEqual(3)
    const card = items.find((i) => i.kind === 'card')
    expect(card?.kind === 'card' && card.expYear).toBe(2029)
  })

  it('seedEntries assigns ids and timestamps', () => {
    const entries = seedEntries(seed)
    expect(new Set(entries.map((e) => e.uuid)).size).toBe(entries.length)
    expect(entries.every((e) => e.updatedAt === NOW)).toBe(true)
  })
})

describe('parseVaultData', () => {
  it('returns an empty vault for anything unrecognised', () => {
    for (const raw of [null, 'x', 42, [], { version: 2, entries: [] }, { version: 1 }]) {
      expect(parseVaultData(raw)).toEqual(EMPTY_VAULT_DATA)
    }
  })

  it('drops bad and duplicate entries individually and reads locked strictly', () => {
    const good = entry('a', note)
    const parsed = parseVaultData({
      version: 1,
      locked: 'yes',
      entries: [
        good,
        { ...good, item: { ...note, title: 'dup' } },
        { uuid: '', updatedAt: 1, item: note },
        { uuid: 'b', updatedAt: -1, item: note },
        { uuid: 'c', updatedAt: 1, item: { kind: 'card' } },
        null
      ]
    })
    expect(parsed).toEqual({ version: 1, locked: false, entries: [good] })
    expect(parseVaultData({ version: 1, locked: true, entries: [] }).locked).toBe(true)
  })
})

describe('loadVault', () => {
  it('seeds and saves on first run, then reads back', async () => {
    const store = createMemoryStore()
    const first = await loadVault(store, seed)
    expect(first.entries).toHaveLength(7)
    expect(await loadVault(store, seed)).toEqual(first)
  })

  it('does not re-seed over stored corrupt data', async () => {
    const store = createMemoryStore({ [STUB_VAULT_KEY]: 'corrupt' })
    expect(await loadVault(store, seed)).toEqual(EMPTY_VAULT_DATA)
    expect(await store.get(STUB_VAULT_KEY)).toBe('corrupt')
  })
})

describe('secret-free views', () => {
  it('subtitles never carry a secret', () => {
    expect(subtitleFor(note)).toBe('Secure note')
    expect(
      subtitleFor({
        kind: 'card',
        title: 'c',
        cardholder: 'Sam Demo',
        number: '5555444433331111',
        expMonth: 1,
        expYear: 2030,
        cvv: '999'
      })
    ).toBe('Card ending 1111')
  })

  it('toSummary omits an absent folder and defaults favorite to false', () => {
    expect(toSummary(entry('a', note))).toEqual({
      uuid: 'a',
      kind: 'note',
      title: 'N',
      subtitle: 'Secure note',
      favorite: false
    })
  })

  it('toMatch and isLoginEntry', () => {
    const login = entry('l', {
      kind: 'login',
      title: 'L',
      urls: [],
      username: 'u',
      password: 'p'
    })
    expect(isLoginEntry(entry('n', note))).toBe(false)
    expect(isLoginEntry(login) && toMatch(login)).toEqual({
      uuid: 'l',
      title: 'L',
      username: 'u',
      kind: 'login'
    })
  })

  it('filterEntries matches folder text and sorts by title', () => {
    const entries = [
      entry('b', { ...note, title: 'B', folder: 'Work' }),
      entry('a', { ...note, title: 'A', folder: 'Work' }),
      entry('c', { ...note, title: 'C' })
    ]
    expect(filterEntries(entries, { query: 'work' }).map((e) => e.uuid)).toEqual(['a', 'b'])
    expect(filterEntries(entries, { query: '   ' })).toHaveLength(3)
    expect(filterEntries(entries, { kind: 'login' })).toEqual([])
  })
})
