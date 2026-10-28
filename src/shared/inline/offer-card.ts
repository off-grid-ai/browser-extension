// The save offer card's channel. The card is an extension page in a frame inside the page
// (src/offer), so the page can neither read the login it shows nor hear what the user types
// into it. It holds the ticket the page's content script was given, and only it may trade
// that ticket for the login, save it or drop it. The worker checks the ticket against the tab
// the card frame is in (sender.tab), never a tab the request names.
//
// The card tells the content script around it only its height and when it is done, by
// postMessage, which the page can see too: so those messages carry nothing else.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import { MAX_SECRET_CHARS, TICKET } from './save-offer'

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
  return p.type === 'offerCard.save' ? parseSave(p, ticket) : null
}

/** What the card frame posts to the content script around it. Nothing secret, ever. */
export type CardFrameMessage =
  { readonly offgridOffer: 'size'; readonly height: number } | { readonly offgridOffer: 'close' }

/** Taller than any card we draw; a frame asking for more is clamped, not obeyed. */
export const MAX_CARD_HEIGHT = 480

export function parseCardFrameMessage(data: unknown): CardFrameMessage | null {
  if (typeof data !== 'object' || data === null) {
    return null
  }
  const m = data as { offgridOffer?: unknown; height?: unknown }
  if (m.offgridOffer === 'close') {
    return { offgridOffer: 'close' }
  }
  if (m.offgridOffer === 'size' && typeof m.height === 'number' && Number.isFinite(m.height)) {
    return {
      offgridOffer: 'size',
      height: Math.min(MAX_CARD_HEIGHT, Math.max(0, Math.ceil(m.height)))
    }
  }
  return null
}
