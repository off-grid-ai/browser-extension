// Validators for vault item payloads: the entry kinds, list summaries, match rows.
// Same discipline as validate.ts: rebuild field by field, null on anything malformed.

import {
  ENTRY_KINDS,
  type AuthenticatorItem,
  type CardItem,
  type EntryKind,
  type IdentityItem,
  type ItemSummary,
  type KeyItem,
  type LoginItem,
  type MatchEntry,
  type NoteItem,
  type VaultItem
} from './types'
import {
  arrayOf,
  asObject,
  isInt,
  isNonEmptyString,
  isString,
  opt,
  optionalBoolean,
  optionalString,
  requiredStrings,
  stringOrNull,
  type Obj
} from './validate'

/** Card numbers travel normalised: digits only. */
export const CARD_NUMBER = /^\d{8,19}$/
export const CARD_CVV = /^\d{0,4}$/
export const CARD_PIN = /^\d{0,12}$/
export const MIN_EXP_YEAR = 1900
export const MAX_EXP_YEAR = 9999

export const IDENTITY_FIELDS = [
  'fullName',
  'email',
  'phone',
  'address1',
  'address2',
  'city',
  'region',
  'postalCode',
  'country'
] as const

export function parseKind(v: unknown): EntryKind | null {
  return ENTRY_KINDS.find((k) => k === v) ?? null
}

/**
 * Validate a list of entries, skipping rows whose kind is a string this version does not know.
 * A newer desktop can add a kind; the rows we know still show. Any other bad row fails the list.
 */
export function knownKindsOf<T>(v: unknown, item: (x: unknown) => T | null): T[] | null {
  const newerKind = (x: unknown): boolean => {
    const kind = asObject(x)?.kind
    return typeof kind === 'string' && parseKind(kind) === null
  }
  return arrayOf(Array.isArray(v) ? v.filter((x) => !newerKind(x)) : v, item)
}

interface Base {
  readonly title: string
  readonly folder?: string
  readonly favorite?: boolean
}

function parseBase(o: Obj): Base | null {
  const folder = optionalString(o, 'folder')
  const favorite = optionalBoolean(o, 'favorite')
  if (!isString(o.title) || folder === null || favorite === null) {
    return null
  }
  return { title: o.title, ...opt('folder', folder), ...opt('favorite', favorite) }
}

function parseLogin(o: Obj, base: Base): LoginItem | null {
  const urls = arrayOf(o.urls, stringOrNull)
  const s = requiredStrings(o, ['username', 'password'])
  const totpSecret = optionalString(o, 'totpSecret')
  const notes = optionalString(o, 'notes')
  if (urls === null || s === null || totpSecret === null || notes === null) {
    return null
  }
  return {
    kind: 'login',
    ...base,
    urls,
    username: s.username,
    password: s.password,
    ...opt('totpSecret', totpSecret),
    ...opt('notes', notes)
  }
}

function parseNote(o: Obj, base: Base): NoteItem | null {
  if (!isString(o.body)) {
    return null
  }
  return { kind: 'note', ...base, body: o.body }
}

function parseCard(o: Obj, base: Base): CardItem | null {
  const s = requiredStrings(o, ['cardholder', 'number', 'cvv'])
  const brand = optionalString(o, 'brand')
  const pin = optionalString(o, 'pin')
  const notes = optionalString(o, 'notes')
  if (s === null || brand === null || pin === null || notes === null) {
    return null
  }
  if (pin !== undefined && !CARD_PIN.test(pin)) {
    return null
  }
  // Desktop can store a partial card number or no number.
  if (!/^\d{0,19}$/.test(s.number) || !CARD_CVV.test(s.cvv)) {
    return null
  }
  if (!isInt(o.expMonth, 1, 12) || !isInt(o.expYear, MIN_EXP_YEAR, MAX_EXP_YEAR)) {
    return null
  }
  return {
    kind: 'card',
    ...base,
    cardholder: s.cardholder,
    number: s.number,
    expMonth: o.expMonth,
    expYear: o.expYear,
    cvv: s.cvv,
    ...opt('brand', brand),
    ...opt('pin', pin),
    ...opt('notes', notes)
  }
}

function parseIdentity(o: Obj, base: Base): IdentityItem | null {
  const s = requiredStrings(o, IDENTITY_FIELDS)
  const company = optionalString(o, 'company')
  const notes = optionalString(o, 'notes')
  if (s === null || company === null || notes === null) {
    return null
  }
  return {
    kind: 'identity',
    ...base,
    fullName: s.fullName,
    email: s.email,
    phone: s.phone,
    address1: s.address1,
    address2: s.address2,
    city: s.city,
    region: s.region,
    postalCode: s.postalCode,
    country: s.country,
    ...opt('company', company),
    ...opt('notes', notes)
  }
}

function parseAuthenticator(o: Obj, base: Base): AuthenticatorItem | null {
  const urls = arrayOf(o.urls, stringOrNull)
  const s = requiredStrings(o, ['issuer', 'account', 'totpSecret'])
  const notes = optionalString(o, 'notes')
  if (urls === null || s === null || notes === null || !s.totpSecret.trim()) {
    return null
  }
  return {
    kind: 'authenticator',
    ...base,
    issuer: s.issuer,
    account: s.account,
    totpSecret: s.totpSecret,
    urls,
    ...opt('notes', notes)
  }
}

function parseKey(o: Obj, base: Base): KeyItem | null {
  const s = requiredStrings(o, ['username', 'secret'])
  const notes = optionalString(o, 'notes')
  if (s === null || notes === null) {
    return null
  }
  return { kind: 'key', ...base, username: s.username, secret: s.secret, ...opt('notes', notes) }
}

const ITEM_PARSERS: Record<EntryKind, (o: Obj, base: Base) => VaultItem | null> = {
  login: parseLogin,
  note: parseNote,
  card: parseCard,
  identity: parseIdentity,
  authenticator: parseAuthenticator,
  key: parseKey
}

/** Validate a full item (with secrets). Null for an unknown kind or any bad field. */
export function parseItem(v: unknown): VaultItem | null {
  const o = asObject(v)
  if (o === null) {
    return null
  }
  const kind = parseKind(o.kind)
  const base = parseBase(o)
  if (kind === null || base === null) {
    return null
  }
  return ITEM_PARSERS[kind](o, base)
}

export function parseSummary(v: unknown): ItemSummary | null {
  const o = asObject(v)
  if (o === null) {
    return null
  }
  const kind = parseKind(o.kind)
  const s = requiredStrings(o, ['title', 'subtitle'])
  const folder = optionalString(o, 'folder')
  if (!isNonEmptyString(o.uuid) || kind === null || s === null || folder === null) {
    return null
  }
  if (typeof o.favorite !== 'boolean') {
    return null
  }
  return {
    uuid: o.uuid,
    kind,
    title: s.title,
    subtitle: s.subtitle,
    ...opt('folder', folder),
    favorite: o.favorite
  }
}

export function parseMatchEntry(v: unknown): MatchEntry | null {
  const o = asObject(v)
  if (o === null) {
    return null
  }
  const kind = parseKind(o.kind)
  const s = requiredStrings(o, ['title', 'username'])
  if (!isNonEmptyString(o.uuid) || kind === null || s === null) {
    return null
  }
  return { uuid: o.uuid, title: s.title, username: s.username, kind }
}
