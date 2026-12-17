// Logins and cards submitted on a page, held in memory until the person answers the save offer. A
// shell, excluded from coverage: what is offered, and for how long, is shared/inline/save-offer.ts,
// the card's pieces are shared/vault/card.ts, both tested. Nothing is saved without a click on Save.

import browser from 'webextension-polyfill'
import type { InlineRequest } from '@shared/inline/contracts'
import type { OfferCardRequest } from '@shared/inline/offer-card'
import {
  desktopAway,
  offerForAnswer,
  SAVE_OFFER_TTL_MS,
  SAVE_OFFER_UNTIL_KEY,
  SaveOffers,
  type SaveOutcome
} from '@shared/inline/save-offer'
import { SAVE_COPY } from '@shared/inline/view-model'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'
import { isWholeNumber, keepsNewerItems, mergeCards } from '@shared/vault/card'
import { refusalText } from '@shared/vault/copy'
import { newRequestId } from '@shared/vault/correlator'
import { desktop } from './desktop'
import { readFramedCard } from './vault'

/** The frame that asked, as the browser reports it (inline.ts). */
interface Frame {
  readonly tabId: number
  readonly origin: string
  readonly sameSiteAsTop: boolean
}

/** Generated logins submitted in a tab, held in memory only until saved, refused or stale. */
const offers = new SaveOffers(() => crypto.randomUUID())

async function saveCard(
  tabId: number,
  req: Extract<OfferCardRequest, { type: 'offerCard.saveCard' }>
): Promise<SaveOutcome> {
  if (!req.isTrusted || !offers.holdsCard(tabId, req.ticket, Date.now())) {
    return { ok: false, reason: 'Nothing to save here any more.' }
  }
  const res = await desktop
    .vault({ id: newRequestId(), type: 'saveCard', ...req.card })
    .catch(() => null)
  if (res?.type === 'saved') {
    offers.drop(tabId, req.ticket)
    return { ok: true }
  }
  return desktopAway(res)
    ? { ok: false, reason: refusalText(res, SAVE_COPY.cardAway), away: true }
    : { ok: false, reason: refusalText(res, 'Not saved.'), retry: true }
}

async function save(
  tabId: number,
  req: Extract<OfferCardRequest, { type: 'offerCard.save' }>
): Promise<SaveOutcome> {
  if (!req.isTrusted) {
    return { ok: false, reason: 'Not saved.' }
  }
  const login = offers.login(tabId, req.ticket, Date.now())
  if (!login) {
    return { ok: false, reason: 'Nothing to save here any more.' }
  }
  // What the user corrected in the card wins over what the page submitted.
  const res = await desktop
    .vault({
      id: newRequestId(),
      type: 'saveLogin',
      origin: login.origin,
      username: req.username,
      password: req.password
    })
    .catch(() => null)
  if (res?.type === 'saved') {
    offers.drop(tabId, req.ticket)
    return { ok: true }
  }
  // Refused: the login stays held, so Save works once the vault is unlocked or Desktop is back.
  return desktopAway(res)
    ? { ok: false, reason: refusalText(res, SAVE_COPY.away), away: true }
    : { ok: false, reason: refusalText(res, 'Not saved.') }
}

/**
 * The save offer card's requests. The tab is the one the card frame is in, as the browser
 * reports it; the ticket must be the one handed to a page in that tab.
 */
export async function handleOfferCard(
  req: OfferCardRequest,
  sender: browser.Runtime.MessageSender
): Promise<unknown> {
  const tabId = sender.tab?.id
  if (tabId === undefined) {
    return null
  }
  switch (req.type) {
    case 'offerCard.get':
      return offers.card(tabId, req.ticket, Date.now())
    case 'offerCard.save':
      return save(tabId, req)
    case 'offerCard.saveCard':
      return saveCard(tabId, req)
    default:
      offers.drop(tabId, req.ticket)
      return null
  }
}

/** Hold a submitted login to offer, unless Desktop has it saved already. */
async function holdOffer(
  req: Extract<InlineRequest, { type: 'inline.offerSave' }>,
  frame: Frame
): Promise<null> {
  const known = await desktop
    .vault({
      id: newRequestId(),
      type: 'loginStatus',
      origin: frame.origin,
      username: req.username,
      password: req.password
    })
    .catch(() => null)
  const offer = offerForAnswer(known)
  if (offer) {
    offers.hold(frame.tabId, {
      origin: frame.origin,
      username: req.username,
      password: req.password,
      at: Date.now(),
      ...(offer.update ? { update: true } : {}),
      ...(offer.away ? { away: true } : {})
    })
    await announceOffer()
  }
  return null
}

/** Pages in this browser ask for a held offer only until it goes stale. */
async function announceOffer(): Promise<void> {
  await browser.storage.local
    .set({ [SAVE_OFFER_UNTIL_KEY]: Date.now() + SAVE_OFFER_TTL_MS })
    .catch(() => undefined)
}

/**
 * Hold a submitted card to offer, unless Desktop has it saved already. What the page's own boxes did
 * not hold is read from the card processors' frames in it, by the worker: the page never sees it.
 */
async function holdCard(
  req: Extract<InlineRequest, { type: 'inline.offerCard' }>,
  frame: Frame
): Promise<null> {
  const { type: _type, ...typed } = req
  const card = isWholeNumber(typed.number)
    ? typed
    : mergeCards([await readFramedCard(frame.tabId), typed])
  if (!isWholeNumber(card.number)) {
    return null
  }
  const status = await desktop.vault({ id: newRequestId(), type: 'status' }).catch(() => null)
  if (status?.type === 'status' && !keepsNewerItems(status)) {
    // A desktop from before card saving: it would refuse this one after the person said Save.
    return null
  }
  const known = await desktop
    .vault({ id: newRequestId(), type: 'cardStatus', ...card })
    .catch(() => null)
  const offer = offerForAnswer(known)
  if (offer) {
    offers.holdCard(frame.tabId, {
      origin: frame.origin,
      card,
      at: Date.now(),
      ...(offer.update ? { update: true } : {}),
      ...(offer.away ? { away: true } : {})
    })
    await announceOffer()
  }
  return null
}

/** Settings › Features › Offer to save. Off, nothing typed on a page is held at all. */
async function ifOffering(hold: () => Promise<null>): Promise<null> {
  const stored = await browser.storage.local.get(PREFS_KEY).catch(() => ({}))
  return parsePrefs((stored as Record<string, unknown>)[PREFS_KEY]).offerToSave ? hold() : null
}

/** The page's half of the save offer. Only a frame on the top page's site may offer. */
export function handleSave(req: InlineRequest, frame: Frame): Promise<unknown> | unknown {
  switch (req.type) {
    case 'inline.offerSave':
      return frame.sameSiteAsTop ? ifOffering(() => holdOffer(req, frame)) : null
    case 'inline.offerCard':
      return frame.sameSiteAsTop ? ifOffering(() => holdCard(req, frame)) : null
    case 'inline.pendingSave':
      return frame.sameSiteAsTop ? offers.ticketFor(frame.tabId, frame.origin, Date.now()) : null
    default:
      return undefined
  }
}
