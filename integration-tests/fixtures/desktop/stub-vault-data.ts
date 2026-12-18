// The stub vault's stored shape: load, validate, seed, and the secret-free views of it.
//
// Storage is untrusted (another version, a corrupted write, a hand edit), so everything read
// back is rebuilt through the protocol's own item validators. A malformed record yields an
// empty vault; a malformed entry is dropped on its own. Nothing here throws on bad data.

import { parseItem } from '../../../src/shared/vault/items'
import type {
  EntryKind,
  ItemSummary,
  LoginItem,
  MatchEntry,
  VaultItem
} from '../../../src/shared/vault/protocol'
import { DEFAULT_RANDOM, generateRandom } from '../vault/generator'
import type { RandomSource } from '../vault/random'
import { asObject, isInt, isNonEmptyString } from '../../../src/shared/vault/validate'
import type { KeyValueStore } from '../../../src/shared/desktop/link'

export const STUB_VAULT_KEY = 'offgrid.desktop-stub.vault.v1'

export interface StubEntry {
  readonly uuid: string
  /** Epoch ms of the last create/update. Drives the audit's "old" list. */
  readonly updatedAt: number
  readonly item: VaultItem
}

export interface StubVaultData {
  readonly version: 1
  readonly locked: boolean
  readonly entries: readonly StubEntry[]
}

export const EMPTY_VAULT_DATA: StubVaultData = { version: 1, locked: false, entries: [] }

function parseEntry(raw: unknown): StubEntry | null {
  const o = asObject(raw)
  if (o === null || !isNonEmptyString(o.uuid) || !isInt(o.updatedAt, 0, Number.MAX_SAFE_INTEGER)) {
    return null
  }
  const item = parseItem(o.item)
  return item === null ? null : { uuid: o.uuid, updatedAt: o.updatedAt, item }
}

/** Validate what came out of storage. Never throws; anything unrecognised is an empty vault. */
export function parseVaultData(raw: unknown): StubVaultData {
  const o = asObject(raw)
  if (o === null || o.version !== 1 || !Array.isArray(o.entries)) {
    return EMPTY_VAULT_DATA
  }
  const seen = new Set<string>()
  const entries: StubEntry[] = []
  for (const e of o.entries.map(parseEntry)) {
    if (e !== null && !seen.has(e.uuid)) {
      seen.add(e.uuid)
      entries.push(e)
    }
  }
  return { version: 1, locked: o.locked === true, entries }
}

export interface SeedContext {
  readonly now: number
  readonly newId: () => string
  readonly rng: RandomSource
}

/** RFC 6238's well-known documentation secret. Not anyone's real second factor. */
export const DEMO_TOTP_SECRET = 'JBSWY3DPEHPK3PXP'

/**
 * Synthetic demo entries only, every title marked "(demo)". Two share a weak password on
 * purpose so the audit screen has something to show.
 */
export function demoItems(now: number, rng: RandomSource): VaultItem[] {
  return [
    {
      kind: 'login',
      title: 'Off Grid gateway (demo)',
      urls: ['http://127.0.0.1:7878'],
      username: 'demo',
      password: generateRandom(DEFAULT_RANDOM, rng)
    },
    {
      kind: 'login',
      title: 'GitHub (demo)',
      urls: ['https://github.com/login'],
      username: 'demo@offgrid.test',
      password: generateRandom(DEFAULT_RANDOM, rng),
      totpSecret: DEMO_TOTP_SECRET,
      favorite: true
    },
    {
      kind: 'login',
      title: 'Demo forum (demo)',
      urls: ['https://forum.example.test'],
      username: 'demo@offgrid.test',
      password: 'password',
      folder: 'Demo'
    },
    {
      kind: 'login',
      title: 'Demo shop (demo)',
      urls: ['https://shop.example.test'],
      username: 'demo@offgrid.test',
      password: 'password',
      folder: 'Demo'
    },
    {
      kind: 'note',
      title: 'Cabin Wi-Fi (demo)',
      body: 'Network: offgrid-demo\nPassword: not-a-real-password'
    },
    {
      kind: 'card',
      title: 'Test Visa (demo)',
      cardholder: 'Sam Demo',
      number: '4111111111111111',
      expMonth: 12,
      expYear: new Date(now).getUTCFullYear() + 3,
      cvv: '123',
      brand: 'Visa'
    },
    {
      kind: 'identity',
      title: 'Sam Demo (demo)',
      fullName: 'Sam Demo',
      email: 'sam@offgrid.test',
      phone: '+1 555 0100',
      address1: '1 Example Street',
      address2: '',
      city: 'Springfield',
      region: 'Demo State',
      postalCode: '00000',
      country: 'Testland'
    },
    {
      kind: 'key',
      title: 'Deploy token (demo)',
      username: 'ci',
      secret: 'tok_demo_not_a_real_key'
    }
  ]
}

export function seedEntries(ctx: SeedContext): StubEntry[] {
  return demoItems(ctx.now, ctx.rng).map((item) => ({
    uuid: ctx.newId(),
    updatedAt: ctx.now,
    item
  }))
}

/**
 * Read the vault. First run (nothing stored) seeds the demo entries and saves them; stored
 * but corrupt data is an empty vault and is NOT re-seeded, so a bad write never resurrects
 * deleted demo data.
 */
export async function loadVault(store: KeyValueStore, seed: SeedContext): Promise<StubVaultData> {
  const raw = await store.get(STUB_VAULT_KEY)
  if (raw !== undefined) {
    return parseVaultData(raw)
  }
  const data: StubVaultData = { version: 1, locked: false, entries: seedEntries(seed) }
  await store.set(STUB_VAULT_KEY, data)
  return data
}

export function saveVault(store: KeyValueStore, data: StubVaultData): Promise<void> {
  return store.set(STUB_VAULT_KEY, data)
}

// ---- Secret-free views --------------------------------------------------------------------

/** What a list row may show: a username, a masked card, an email. Never a secret. */
export function subtitleFor(item: VaultItem): string {
  switch (item.kind) {
    case 'login':
      return item.username
    case 'note':
      return 'Secure note'
    case 'card':
      // As Desktop words it: the brand is in the title.
      return `•••• ${item.number.slice(-4)}`
    case 'key':
      return item.username
    case 'authenticator':
      return [item.issuer, item.account].filter(Boolean).join(' · ')
    default:
      return item.email
  }
}

export function toSummary(e: StubEntry): ItemSummary {
  return {
    uuid: e.uuid,
    kind: e.item.kind,
    title: e.item.title,
    subtitle: subtitleFor(e.item),
    ...(e.item.folder === undefined ? {} : { folder: e.item.folder }),
    favorite: e.item.favorite === true
  }
}

export type LoginEntry = StubEntry & { readonly item: LoginItem }

export function isLoginEntry(e: StubEntry): e is LoginEntry {
  return e.item.kind === 'login'
}

export function toMatch(e: LoginEntry): MatchEntry {
  return { uuid: e.uuid, title: e.item.title, username: e.item.username, kind: 'login' }
}

function haystack(e: StubEntry): string {
  const urls = e.item.kind === 'login' ? e.item.urls.join(' ') : ''
  return [e.item.title, subtitleFor(e.item), e.item.folder ?? '', urls].join(' ').toLowerCase()
}

/** The `list` filter: optional kind, optional case-insensitive query. Sorted by title. */
export function filterEntries(
  entries: readonly StubEntry[],
  filter: { readonly kind?: EntryKind; readonly query?: string }
): StubEntry[] {
  const q = filter.query?.trim().toLowerCase() ?? ''
  return entries
    .filter((e) => filter.kind === undefined || e.item.kind === filter.kind)
    .filter((e) => q === '' || haystack(e).includes(q))
    .sort((a, b) => a.item.title.localeCompare(b.item.title))
}
