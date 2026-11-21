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
import { MAX_SECRET_CHARS } from './save-offer'

export type InlineRequest =
  | { readonly type: 'inline.generate' }
  /**
   * How many saved logins the sending frame's site has, and a ticket for the picker frame
   * (./picker.ts) to list them. Never the usernames: those go only to the picker.
   */
  | { readonly type: 'inline.matches' }
  /** Fill one of them into the sending frame. `isTrusted` is the click's. */
  | { readonly type: 'inline.fill'; readonly uuid: string; readonly isTrusted: boolean }
  /** Bring Off Grid AI Desktop forward to unlock the vault. */
  | { readonly type: 'inline.unlock' }
  /** A generated password was submitted here: hold it to offer saving. Not saved yet. */
  | { readonly type: 'inline.offerSave'; readonly username: string; readonly password: string }
  /**
   * Is there a held login to offer on this page? Answers a ticket only. Saving and Not now are
   * the card frame's requests (./offer-card.ts), never the page's.
   */
  | { readonly type: 'inline.pendingSave' }
  /** Put the public-suffix list into the sending frame, before its first fill (content/psl-lazy.ts). */
  | { readonly type: 'inline.psl' }
  /** Open the panel's vault searched for this site. `isTrusted` is the click's. */
  | { readonly type: 'inline.openVault'; readonly isTrusted: boolean }

export type InlineGeneration = { readonly password: string } | { readonly note: string }

export interface InlineAccount {
  readonly uuid: string
  readonly title: string
  readonly username: string
}

export type InlineMatches =
  | {
      readonly state: 'ready'
      readonly site: string
      readonly count: number
      /** Opens the picker frame for this page frame; absent when there is nothing to list. */
      readonly ticket?: string
    }
  | { readonly state: Exclude<VaultGate, 'unlocked'> }

/** A vault id: the desktop's KeePass ids are base64, so / + and = belong. Never a path (no dots). */
export const UUID = /^[A-Za-z0-9+/=_-]{1,128}$/

const BARE = new Set([
  'inline.generate',
  'inline.matches',
  'inline.unlock',
  'inline.pendingSave',
  'inline.psl'
])
const TRUSTED_CLICK = new Set(['inline.openVault'])

function parseOfferSave(p: Record<string, unknown>): InlineRequest | null {
  const { username, password } = p
  return typeof username === 'string' &&
    typeof password === 'string' &&
    password.length > 0 &&
    password.length <= MAX_SECRET_CHARS &&
    username.length <= MAX_SECRET_CHARS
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
  if (p.type === 'inline.fill' && typeof p.uuid === 'string' && UUID.test(p.uuid)) {
    return typeof p.isTrusted === 'boolean'
      ? { type: 'inline.fill', uuid: p.uuid, isTrusted: p.isTrusted }
      : null
  }
  return null
}
