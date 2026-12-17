// The save offer card's channel. The card is an extension page in a frame inside the page
// (src/offer), so the page can neither read the login it shows nor hear what the user types
// into it. It holds the ticket the page's content script was given, and only it may trade
// that ticket for the login, save it or drop it. The worker checks the ticket against the tab
// the card frame is in (sender.tab), never a tab the request names.
//
// The card tells the content script around it only its height and when it is done
// (./frame-message.ts).

import { MESSAGE_SOURCE } from '../messaging/contracts'
import { parseSubmittedCard } from '../vault/card'
import type { SubmittedCard } from '../vault/types'
import { TICKET } from './frame-message'
import { MAX_SECRET_CHARS } from './save-offer'

/** The card page, relative to the extension root. Web-accessible to http(s) pages only. */
export const OFFER_CARD_PATH = 'src/offer/index.html'

export type OfferCardRequest =
  /** The login this ticket stands for: site, username and password, to show and edit. */
  | { readonly type: 'offerCard.get'; readonly ticket: string }
  /** Save it with the user's edits. `isTrusted` is the click's. */
  | {
      readonly type: 'offerCard.save'
      readonly ticket: string
      readonly isTrusted: boolean
      readonly username: string
      readonly password: string
    }
  /** The same for a card. */
  | {
      readonly type: 'offerCard.saveCard'
      readonly ticket: string
      readonly isTrusted: boolean
      readonly card: SubmittedCard
    }
  /** Not now: forget it. */
  | { readonly type: 'offerCard.discard'; readonly ticket: string }

const isText = (v: unknown, min: number): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= MAX_SECRET_CHARS

function parseSave(p: Record<string, unknown>, ticket: string): OfferCardRequest | null {
  const { isTrusted, username, password } = p
  return typeof isTrusted === 'boolean' && isText(username, 0) && isText(password, 1)
    ? { type: 'offerCard.save', ticket, isTrusted, username, password }
    : null
}

export function parseOfferCardRequest(raw: unknown): OfferCardRequest | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; payload?: unknown }
  const p = env.payload as Record<string, unknown> | null
  if (env.source !== MESSAGE_SOURCE || typeof p !== 'object' || p === null) {
    return null
  }
  const { ticket } = p
  if (typeof ticket !== 'string' || !TICKET.test(ticket)) {
    return null
  }
  if (p.type === 'offerCard.get' || p.type === 'offerCard.discard') {
    return { type: p.type, ticket }
  }
  if (p.type === 'offerCard.saveCard') {
    const card = parseSubmittedCard(p.card)
    return card && typeof p.isTrusted === 'boolean'
      ? { type: 'offerCard.saveCard', ticket, isTrusted: p.isTrusted, card }
      : null
  }
  return p.type === 'offerCard.save' ? parseSave(p, ticket) : null
}
