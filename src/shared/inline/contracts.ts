// The ONLY requests a content script may send the worker: the in-field vault (the key icon
// inside a login field and its account list, LastPass-style).
//
// A content script lives in a page the user does not control, so this channel is kept
// separate from the panel's contract and as small as possible. The site is never taken from
// the request: the worker uses the browser's record of the sending frame (sender.url), and
// the desktop re-checks it before revealing a password.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import type { VaultGate } from '../vault/gate'

export type InlineRequest =
  /** Saved logins for the sending frame's site. No secrets. */
  | { readonly type: 'inline.matches' }
  /** Fill one of them into the sending frame. `isTrusted` is the click's. */
  | { readonly type: 'inline.fill'; readonly uuid: string; readonly isTrusted: boolean }
  /** Bring Off Grid AI Desktop forward to unlock the vault. */
  | { readonly type: 'inline.unlock' }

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

export function parseInlineRequest(raw: unknown): InlineRequest | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; payload?: unknown }
  const p = env.payload as Record<string, unknown> | null
  if (env.source !== MESSAGE_SOURCE || typeof p !== 'object' || p === null) {
    return null
  }
  if (p.type === 'inline.matches' || p.type === 'inline.unlock') {
    return { type: p.type }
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
