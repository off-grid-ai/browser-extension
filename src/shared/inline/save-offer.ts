// "Save this password?" after a login is submitted, typed or generated, LastPass-style.
// Desktop says whether the login is new, changed or already saved; a saved one is not offered.
//
// The submit often navigates away, which ends the content script that saw it. So the worker
// holds the login in memory for a short while, keyed by tab and site, and the next page in that
// tab asks whether there is one to offer. The offer shows the username and password the user
// typed on that same site, inside the extension's closed shadow root, so they can correct either
// before saving, as LastPass does. Nothing reaches the vault until a real click on Save. Pure.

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

/** What the offer card shows and lets the user edit before saving. */
export interface SaveOffer {
  readonly site: string
  readonly username: string
  readonly password: string
  readonly update?: boolean
}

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

export class SaveOffers {
  private readonly held = new Map<number, HeldLogin>()

  hold(tabId: number, login: HeldLogin): void {
    if (login.password && login.password.length <= MAX_SECRET_CHARS) {
      this.held.set(tabId, {
        ...login,
        username: login.username.slice(0, MAX_SECRET_CHARS)
      })
    }
  }

  private live(tabId: number, origin: string, now: number): HeldLogin | null {
    const h = this.held.get(tabId)
    if (!h) {
      return null
    }
    if (now - h.at > SAVE_OFFER_TTL_MS) {
      this.held.delete(tabId)
      return null
    }
    return h.origin === origin ? h : null
  }

  /** The offer for this tab's page, if it is on the site the login was submitted to. */
  peek(tabId: number, origin: string, now: number): SaveOffer | null {
    const h = this.live(tabId, origin, now)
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
  take(tabId: number, origin: string, now: number): HeldLogin | null {
    const h = this.live(tabId, origin, now)
    if (h) {
      this.held.delete(tabId)
    }
    return h
  }

  drop(tabId: number): void {
    this.held.delete(tabId)
  }
}
