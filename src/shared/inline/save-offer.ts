// "Save this password?" after a login is submitted, typed or generated, LastPass-style.
// Desktop says whether the login is new, changed or already saved; a saved one is not offered.
//
// The submit often navigates away, which ends the content script that saw it. So the worker
// holds the login in memory for a short while, keyed by tab and site, and the next page in that
// tab asks whether there is one to offer. The page only ever gets a ticket back. The card that
// shows the username and password for editing is an extension page in a frame (src/offer),
// which trades the ticket for the login with the worker, so neither the plaintext nor the
// user's keystrokes on it reach the page. Nothing reaches the vault until a real click on
// Save in that card. Pure.

import type { SubmittedCard, VaultResponse } from '../vault/protocol'

export const SAVE_OFFER_TTL_MS = 2 * 60_000

/**
 * Until when an offer may be held (ms since epoch), in storage.local. A page asks the worker only
 * while this is in the future, so a page load in a tab with nothing to offer wakes no worker.
 */
export const SAVE_OFFER_UNTIL_KEY = 'inline.saveOfferUntil'

/** Whether a page should ask the worker for a held offer: one was held within the offer's life. */
export function offerMayBeHeld(until: unknown, now: number): boolean {
  return typeof until === 'number' && until > now
}
/** Generous for any real password; refuses a page stuffing megabytes through the channel. */
export const MAX_SECRET_CHARS = 1024

interface HeldBase {
  readonly origin: string
  readonly at: number
  /** Desktop has this username for the site with another password: offer an update. */
  readonly update?: boolean
  /** Desktop did not answer when the login was submitted: the card says to open it. */
  readonly away?: boolean
}

export interface HeldLogin extends HeldBase {
  readonly username: string
  readonly password: string
}

/** A card submitted on a payment form. */
export interface HeldCard extends HeldBase {
  readonly card: SubmittedCard
}

/** What the page's content script is told: that there is an offer, and nothing about it. */
export interface SaveOfferTicket {
  readonly ticket: string
}

/** What the extension's own card frame shows and lets the user edit before saving. */
interface OfferBase {
  readonly site: string
  readonly update?: boolean
  readonly away?: boolean
}
export interface OfferLogin extends OfferBase {
  readonly username: string
  readonly password: string
}
export interface OfferPayment extends OfferBase {
  readonly card: SubmittedCard
}
export type OfferCard = OfferLogin | OfferPayment

/** How a Save in the card ended. A refused login stays held, so Save works once Desktop is back. */
export type SaveOutcome =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly reason: string
      readonly away?: true
      /** The person can correct what they typed and press Save again. */
      readonly retry?: true
    }

export { TICKET } from './frame-message'

/** Any submitted login with a password may be offered; Desktop then rules out saved ones. */
export function shouldOfferSave(submitted: { readonly password: string } | null): boolean {
  return Boolean(submitted?.password)
}

/** Desktop's answer decides: only a new or changed login is offered. */
export function offerFor(status: string | undefined): { readonly update: boolean } | null {
  if (status === 'saved') {
    return null
  }
  return { update: status === 'changed' }
}

/** Desktop is not there to ask: not running, not reachable, or it failed. */
export function desktopAway(answer: VaultResponse | null): boolean {
  return (
    answer === null ||
    answer.type === 'error' ||
    (answer.type === 'denied' && answer.reason === 'desktop_unavailable')
  )
}

/**
 * Desktop's reply to `loginStatus`. A locked vault cannot check yet, and a Desktop that is away
 * cannot answer, so both are offered: the card says what to do, and the login is never dropped
 * without a word. A browser that is not paired, or has no Pro, has no vault to save to: nothing.
 */
export function offerForAnswer(
  answer: VaultResponse | null
): { readonly update: boolean; readonly away?: true } | null {
  if (answer?.type === 'loginStatus') {
    return offerFor(answer.status)
  }
  if (answer?.type === 'denied' && answer.reason === 'locked') {
    return offerFor(undefined)
  }
  return desktopAway(answer) ? { update: false, away: true } : null
}

const siteOf = (origin: string): string => {
  try {
    return new URL(origin).hostname
  } catch {
    return origin
  }
}

type Held = (HeldLogin | HeldCard) & { readonly ticket: string }

export class SaveOffers {
  private readonly held = new Map<number, Held>()

  constructor(private readonly newTicket: () => string) {}

  hold(tabId: number, login: HeldLogin): void {
    if (login.password && login.password.length <= MAX_SECRET_CHARS) {
      this.held.set(tabId, {
        ...login,
        username: login.username.slice(0, MAX_SECRET_CHARS),
        ticket: this.newTicket()
      })
    }
  }

  holdCard(tabId: number, card: HeldCard): void {
    this.held.set(tabId, { ...card, ticket: this.newTicket() })
  }

  private live(tabId: number, now: number): Held | null {
    const h = this.held.get(tabId)
    if (!h) {
      return null
    }
    if (now - h.at > SAVE_OFFER_TTL_MS) {
      this.held.delete(tabId)
      return null
    }
    return h
  }

  private byTicket(tabId: number, ticket: string, now: number): Held | null {
    const h = this.live(tabId, now)
    return h?.ticket === ticket ? h : null
  }

  /** The page's question: is there an offer for this tab on the site the login was sent to? */
  ticketFor(tabId: number, origin: string, now: number): SaveOfferTicket | null {
    const h = this.live(tabId, now)
    return h?.origin === origin ? { ticket: h.ticket } : null
  }

  /** The card frame's question, in the same tab, with the ticket the page was given. */
  card(tabId: number, ticket: string, now: number): OfferCard | null {
    const h = this.byTicket(tabId, ticket, now)
    return h
      ? {
          site: siteOf(h.origin),
          ...('card' in h ? { card: h.card } : { username: h.username, password: h.password }),
          ...(h.update ? { update: true } : {}),
          ...(h.away ? { away: true } : {})
        }
      : null
  }

  /** The login to save. It stays held until `drop`: a refused save can be tried again. */
  login(tabId: number, ticket: string, now: number): HeldLogin | null {
    const h = this.byTicket(tabId, ticket, now)
    if (!h || 'card' in h) {
      return null
    }
    const { ticket: _ticket, ...login } = h
    return login
  }

  /** Whether this ticket still stands for a card to save. */
  holdsCard(tabId: number, ticket: string, now: number): boolean {
    const h = this.byTicket(tabId, ticket, now)
    return h !== null && 'card' in h
  }

  drop(tabId: number, ticket: string): void {
    if (this.held.get(tabId)?.ticket === ticket) {
      this.held.delete(tabId)
    }
  }
}
