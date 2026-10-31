// The item editor's rules: which fields each kind has, how a typed value becomes an item
// field, and whether the result is savable. The view renders these; it decides nothing.

import { parseItem } from './items'
import type { EntryKind, VaultItem } from './types'

export interface FieldSpec {
  readonly key: string
  readonly label: string
  /** Masked by default, revealed on request, copied without being shown. */
  readonly secret?: boolean
  readonly multiline?: boolean
  readonly numeric?: boolean
  /** A password the generator can fill. */
  readonly generate?: boolean
  readonly placeholder?: string
  /** An on/off choice, not text. */
  readonly toggle?: boolean
}

/** Every kind can sit in a folder and be a favorite, as in Desktop's vault. */
const SHARED_FIELDS: readonly FieldSpec[] = [
  { key: 'folder', label: 'Folder', placeholder: 'Work/Email' },
  { key: 'favorite', label: 'Favorite', toggle: true }
]

/** The text a toggle field holds when it is on. */
export const TOGGLE_ON = 'Yes'

export const FIELDS: Readonly<Record<EntryKind, readonly FieldSpec[]>> = {
  login: [
    { key: 'title', label: 'Name' },
    { key: 'urls', label: 'Websites', placeholder: 'https://example.com, https://app.example.com' },
    { key: 'username', label: 'Username' },
    { key: 'password', label: 'Password', secret: true, generate: true },
    {
      key: 'totpSecret',
      label: 'One-time code secret',
      secret: true,
      placeholder: 'Setup key or otpauth:// link'
    },
    { key: 'notes', label: 'Notes', multiline: true },
    ...SHARED_FIELDS
  ],
  note: [
    { key: 'title', label: 'Name' },
    { key: 'body', label: 'Note', multiline: true, secret: true },
    ...SHARED_FIELDS
  ],
  card: [
    { key: 'title', label: 'Name' },
    { key: 'cardholder', label: 'Name on card' },
    { key: 'number', label: 'Number', secret: true },
    { key: 'expMonth', label: 'Expiry month', numeric: true, placeholder: 'MM' },
    { key: 'expYear', label: 'Expiry year', numeric: true, placeholder: 'YYYY' },
    { key: 'cvv', label: 'Security code', secret: true },
    ...SHARED_FIELDS
  ],
  authenticator: [
    { key: 'title', label: 'Name' },
    { key: 'issuer', label: 'Issuer', placeholder: 'GitHub' },
    { key: 'account', label: 'Account' },
    {
      key: 'totpSecret',
      label: 'Setup key',
      secret: true,
      placeholder: 'Setup key or otpauth:// link'
    },
    { key: 'urls', label: 'Websites', placeholder: 'https://example.com' },
    ...SHARED_FIELDS
  ],
  identity: [
    { key: 'title', label: 'Name' },
    { key: 'fullName', label: 'Full name' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Phone' },
    { key: 'company', label: 'Company' },
    { key: 'address1', label: 'Address' },
    { key: 'address2', label: 'Address line 2' },
    { key: 'city', label: 'City' },
    { key: 'region', label: 'State or region' },
    { key: 'postalCode', label: 'Postal code' },
    { key: 'country', label: 'Country' },
    ...SHARED_FIELDS
  ]
}

export function emptyItem(kind: EntryKind): VaultItem {
  switch (kind) {
    case 'login':
      return { kind, title: '', urls: [], username: '', password: '' }
    case 'note':
      return { kind, title: '', body: '' }
    case 'authenticator':
      return { kind, title: '', issuer: '', account: '', totpSecret: '', urls: [] }
    case 'card':
      return {
        kind,
        title: '',
        cardholder: '',
        number: '',
        expMonth: 1,
        expYear: new Date().getFullYear(),
        cvv: ''
      }
    default:
      return {
        kind: 'identity',
        title: '',
        fullName: '',
        email: '',
        phone: '',
        address1: '',
        address2: '',
        city: '',
        region: '',
        postalCode: '',
        country: ''
      }
  }
}

/** The text an input shows for a field. */
export function fieldText(item: VaultItem, key: string): string {
  const v = (item as unknown as Record<string, unknown>)[key]
  if (Array.isArray(v)) {
    return v.join(', ')
  }
  if (typeof v === 'boolean') {
    return v ? TOGGLE_ON : ''
  }
  return v === undefined || v === null ? '' : String(v)
}

const OPTIONAL = new Set(['folder', 'totpSecret', 'notes', 'company'])

/** Apply typed text to a field: lists split, numbers parsed, card digits normalised. */
export function applyField(item: VaultItem, key: string, text: string): VaultItem {
  const next = { ...(item as unknown as Record<string, unknown>) }
  if (key === 'urls') {
    next.urls = text
      .split(/[\s,]+/)
      .map((u) => u.trim())
      .filter(Boolean)
  } else if (key === 'favorite') {
    if (text === TOGGLE_ON) {
      next.favorite = true
    } else {
      delete next.favorite
    }
  } else if (key === 'expMonth' || key === 'expYear') {
    next[key] = Number.parseInt(text.replace(/\D/g, ''), 10) || 0
  } else if (key === 'number' || key === 'cvv') {
    next[key] = text.replace(/[\s-]/g, '')
  } else if (OPTIONAL.has(key) && text === '') {
    delete next[key]
  } else {
    next[key] = text
  }
  return next as unknown as VaultItem
}

/** The item if it is complete enough to save, else a reason to show. */
export function readyToSave(
  item: VaultItem
): { ok: true; item: VaultItem } | { ok: false; reason: string } {
  if (!item.title.trim()) {
    return { ok: false, reason: 'Give it a name.' }
  }
  const parsed = parseItem(item)
  // Any stored card opens, but a card saved here needs no number, its last four, or the full number.
  const shortNumber = parsed?.kind === 'card' && parsed.number !== '' && parsed.number.length < 4
  if (!parsed || shortNumber) {
    return {
      ok: false,
      reason:
        item.kind === 'card'
          ? 'Check the card number (at least 4 digits, or leave it empty), expiry month (1-12), year (4 digits) and code.'
          : 'Some fields are not valid.'
    }
  }
  return { ok: true, item: parsed }
}
