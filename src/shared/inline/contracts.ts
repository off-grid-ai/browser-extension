// The ONLY requests a content script may send the worker: the in-field vault (the key icon
// inside a login field and its account list, LastPass-style, and the suggested password on a
// new-password field with its offer to save).
//
// A content script lives in a page the user does not control, so this channel is kept
// separate from the panel's contract and as small as possible. The site is never taken from
// the request: the worker uses the browser's record of the sending frame (sender.url), and
// the desktop re-checks it before revealing a password.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import type { VaultGate } from '../vault/gate'

export type InlineRequest =
  | { readonly type: 'inline.generate' }
  /** Saved logins for the sending frame's site. No secrets. */
  | { readonly type: 'inline.matches' }
  /** Fill one of them into the sending frame. `isTrusted` is the click's. */
  | { readonly type: 'inline.fill'; readonly uuid: string; readonly isTrusted: boolean }
  /** Bring Off Grid AI Desktop forward to unlock the vault. */
  | { readonly type: 'inline.unlock' }
  /** A generated password was submitted here: hold it to offer saving. Not saved yet. */
  | { readonly type: 'inline.offerSave'; readonly username: string; readonly password: string }
  /** Is there a held login to offer on this page? Answers the site and username only. */
  | { readonly type: 'inline.pendingSave' }
  /** Save the held login to the vault, with the user's edits. `isTrusted` is the click's. */
  | {
      readonly type: 'inline.save'
      readonly isTrusted: boolean
      readonly username?: string
      readonly password?: string
    }
  /** Not now: forget the held login. */
  | { readonly type: 'inline.discardSave' }
  /** Open the panel's vault searched for this site. `isTrusted` is the click's. */
  | { readonly type: 'inline.openVault'; readonly isTrusted: boolean }

export type InlineGeneration = { readonly password: string } | { readonly note: string }

export interface InlineAccount {
  readonly uuid: string
  readonly title: string
  readonly username: string
}

export type InlineMatches =
  | { readonly state: 'ready'; readonly site: string; readonly accounts: readonly InlineAccount[] }
  | { readonly state: Exclude<VaultGate, 'unlocked'> }

/** A vault id: the desktop's KeePass ids are base64, so / + and = belong. Never a path (no dots). */
const UUID = /^[A-Za-z0-9+/=_-]{1,128}$/
const MAX_FIELD = 1024

const BARE = new Set([
  'inline.generate',
  'inline.matches',
  'inline.unlock',
  'inline.pendingSave',
  'inline.discardSave'
])
const TRUSTED_CLICK = new Set(['inline.openVault'])

/** Save may carry the username and password as the user edited them in the offer. */
function parseSave(p: Record<string, unknown>): InlineRequest | null {
  const { isTrusted, username, password } = p
  if (typeof isTrusted !== 'boolean') {
    return null
  }
  if (username !== undefined && (typeof username !== 'string' || username.length > MAX_FIELD)) {
    return null
  }
  if (
    password !== undefined &&
    (typeof password !== 'string' || password.length === 0 || password.length > MAX_FIELD)
  ) {
    return null
  }
  return {
    type: 'inline.save',
    isTrusted,
    ...(username === undefined ? {} : { username }),
    ...(password === undefined ? {} : { password })
  }
}

function parseOfferSave(p: Record<string, unknown>): InlineRequest | null {
  const { username, password } = p
  return typeof username === 'string' &&
    typeof password === 'string' &&
    password.length > 0 &&
    password.length <= MAX_FIELD &&
    username.length <= MAX_FIELD
    ? { type: 'inline.offerSave', username, password }
    : null
}

export function parseInlineRequest(raw: unknown): InlineRequest | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; payload?: unknown }
  const p = env.payload as Record<string, unknown> | null
  if (env.source !== MESSAGE_SOURCE || typeof p !== 'object' || p === null) {
    return null
  }
  if (BARE.has(p.type as string)) {
    return { type: p.type } as InlineRequest
  }
  if (TRUSTED_CLICK.has(p.type as string)) {
    return typeof p.isTrusted === 'boolean'
      ? ({ type: p.type, isTrusted: p.isTrusted } as InlineRequest)
      : null
  }
  if (p.type === 'inline.offerSave') {
    return parseOfferSave(p)
  }
  if (p.type === 'inline.save') {
    return parseSave(p)
  }
  if (p.type === 'inline.fill' && typeof p.uuid === 'string' && UUID.test(p.uuid)) {
    return typeof p.isTrusted === 'boolean'
      ? { type: 'inline.fill', uuid: p.uuid, isTrusted: p.isTrusted }
      : null
  }
  return null
}

/**
 * The accounts the in-field list shows: those matching what is in the field, or all of them
 * when nothing matches (a field prefilled with another address must not empty the list,
 * which is how LastPass behaves too).
 */
export function filterAccounts(
  accounts: readonly InlineAccount[],
  typed: string
): readonly InlineAccount[] {
  const q = typed.trim().toLowerCase()
  const hits = q
    ? accounts.filter(
        (a) => a.username.toLowerCase().includes(q) || a.title.toLowerCase().includes(q)
      )
    : accounts
  return hits.length ? hits : accounts
}
