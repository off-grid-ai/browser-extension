// The ONLY requests a content script may send the worker: the in-field vault (the key icon
// inside a login field and its account list, LastPass-style, and the suggested password on a
// new-password field with its offer to save).
//
// A content script lives in a page the user does not control, so this channel is kept
// separate from the panel's contract and as small as possible. The site is never taken from
// the request: the worker uses the browser's record of the sending frame (sender.url), and
// the desktop re-checks it before revealing a password.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import { parseSubmittedCard } from '../vault/card'
import type { SubmittedCard } from '../vault/types'
import { MAX_SECRET_CHARS } from './save-offer'

export type InlineRequest =
  | { readonly type: 'inline.generate' }
  /**
   * How many saved logins the sending frame's site has, and a ticket for the picker frame
   * (./picker.ts) to list them. Never the usernames: those go only to the picker.
   */
  | { readonly type: 'inline.matches' }
  /**
   * How many cards are saved, for a card box in the sending frame. In a card processor's frame,
   * `show` opens the list in the page around it: that frame is too small to draw one.
   */
  | { readonly type: 'inline.cards'; readonly show: boolean }
  /** The person types in a processor's card box: the list in the page around it steps aside. */
  | { readonly type: 'inline.cardsAway' }
  /** A card was submitted here: hold it to offer saving. Boxes in payment frames come empty. */
  | ({ readonly type: 'inline.offerCard' } & SubmittedCard)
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

export type { InlineMatches } from './matches'

/** A vault id: the desktop's KeePass ids are base64, so / + and = belong. Never a path (no dots). */
export const UUID = /^[A-Za-z0-9+/=_-]{1,128}$/

const BARE = new Set([
  'inline.generate',
  'inline.matches',
  'inline.cardsAway',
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

const WITH_FIELDS: Readonly<Record<string, (p: Record<string, unknown>) => InlineRequest | null>> =
  {
    'inline.cards': (p) =>
      typeof p.show === 'boolean' ? { type: 'inline.cards', show: p.show } : null,
    'inline.offerCard': (p) => {
      const card = parseSubmittedCard(p)
      return card ? { type: 'inline.offerCard', ...card } : null
    },
    'inline.offerSave': parseOfferSave,
    'inline.fill': (p) =>
      typeof p.uuid === 'string' && UUID.test(p.uuid) && typeof p.isTrusted === 'boolean'
        ? { type: 'inline.fill', uuid: p.uuid, isTrusted: p.isTrusted }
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
  return Object.hasOwn(WITH_FIELDS, p.type as string)
    ? (WITH_FIELDS[p.type as string]?.(p) ?? null)
    : null
}
