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

import type { VaultResponse } from '../vault/protocol'

export const SAVE_OFFER_TTL_MS = 2 * 60_000
/** Generous for any real password; refuses a page stuffing megabytes through the channel. */
export const MAX_SECRET_CHARS = 1024

export interface HeldLogin {
  readonly origin: string
  readonly username: string
  readonly password: string
  readonly at: number
  /** Desktop has this username for the site with another password: offer an update. */
  readonly update?: boolean
}

/** What the page's content script is told: that there is an offer, and nothing about it. */
export interface SaveOfferTicket {
  readonly ticket: string
}

/** What the extension's own card frame shows and lets the user edit before saving. */
export interface OfferCard {
  readonly site: string
  readonly username: string
  readonly password: string
  readonly update?: boolean
}

/** A ticket as SaveOffers issues them (crypto.randomUUID). */
export const TICKET = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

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

/**
 * Desktop's reply to `loginStatus`. A locked vault cannot check yet, and saving asks Desktop to
 * unlock, so it is offered. With no Desktop answer (not reachable, not paired, no Pro, an error)
 * vault work pauses, so nothing is offered.
 */
export function offerForAnswer(answer: VaultResponse | null): { readonly update: boolean } | null {
  if (answer?.type === 'loginStatus') {
    return offerFor(answer.status)
  }
  return answer?.type === 'denied' && answer.reason === 'locked' ? offerFor(undefined) : null
}

const siteOf = (origin: string): string => {
  try {
    return new URL(origin).hostname
  } catch {
    return origin
  }
}

interface Held extends HeldLogin {
  readonly ticket: string
}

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
          username: h.username,
          password: h.password,
          ...(h.update ? { update: true } : {})
        }
      : null
  }

  /** Hand the login over to save, once. */
  take(tabId: number, ticket: string, now: number): HeldLogin | null {
    const h = this.byTicket(tabId, ticket, now)
    if (!h) {
      return null
    }
    this.held.delete(tabId)
    const { ticket: _ticket, ...login } = h
    return login
  }

  drop(tabId: number, ticket: string): void {
    if (this.held.get(tabId)?.ticket === ticket) {
      this.held.delete(tabId)
    }
  }
}
