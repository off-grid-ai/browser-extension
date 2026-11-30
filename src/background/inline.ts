import { generateInline } from '@shared/inline/generate'
import { SUGGEST_PREFS_KEY } from '@shared/inline/suggest'
// The in-field vault (key icon in a login field, LastPass-style), answered for the exact
// frame that asked. A shell, excluded from coverage: the request contract is
// shared/inline/contracts.ts, the vault states are shared/vault/gate.ts, the origin rules are
// shared/autofill/origin.ts, all tested.
//
// The site always comes from the browser's record of the sending frame (sender.url), never
// from the page. The desktop re-checks it before it reveals a password.

import browser from 'webextension-polyfill'
import { isSameSite, originForRequest } from '@shared/autofill/origin'
import { envelope, type FillResult } from '@shared/messaging/contracts'
import type { InlineMatches, InlineRequest } from '@shared/inline/contracts'
import type { OfferCardRequest } from '@shared/inline/offer-card'
import { PickerTickets, type PickerAccounts, type PickerRequest } from '@shared/inline/picker'
import { PANEL_ROUTE_KEY, vaultRouteFor } from '@shared/inline/panel-route'
import {
  desktopAway,
  offerForAnswer,
  SAVE_OFFER_TTL_MS,
  SAVE_OFFER_UNTIL_KEY,
  SaveOffers,
  type SaveOutcome
} from '@shared/inline/save-offer'
import { SAVE_COPY, SUGGEST_COPY } from '@shared/inline/view-model'
import { newRequestId } from '@shared/vault/correlator'
import { vaultGate } from '@shared/vault/gate'
import { desktop } from './desktop'
import { refusalText } from '@shared/vault/copy'
import { openPanel } from './panel'
import { itemFor } from './vault'
import { boundFill, type FillReply } from '@shared/autofill/bound-fill'

interface Frame {
  readonly tabId: number
  readonly frameId: number
  readonly origin: string
  /** The frame is the tab's top page, or on the same site as it. */
  readonly sameSiteAsTop: boolean
  readonly windowId: number | undefined
}

function frameOf(sender: browser.Runtime.MessageSender): Frame | null {
  const origin = originForRequest(sender.url ?? '')
  const tabId = sender.tab?.id
  if (!origin || tabId === undefined) {
    return null
  }
  return {
    tabId,
    frameId: sender.frameId ?? 0,
    origin,
    sameSiteAsTop: isSameSite(sender.tab?.url ?? '', sender.url ?? ''),
    windowId: sender.tab?.windowId
  }
}

/** Which page frame each open picker belongs to: the frame it fills, never one it names. */
const pickers = new PickerTickets<Frame>(() => crypto.randomUUID())

/** Generated logins submitted in a tab, held in memory only until saved, refused or stale. */
const offers = new SaveOffers(() => crypto.randomUUID())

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
    default:
      offers.drop(tabId, req.ticket)
      return null
  }
}

async function openVault(frame: Frame, isTrusted: boolean): Promise<FillResult> {
  if (!isTrusted) {
    return { ok: false, reason: SUGGEST_COPY.openPanel }
  }
  await browser.storage.session.set({ [PANEL_ROUTE_KEY]: vaultRouteFor(frame.origin, Date.now()) })
  try {
    await openPanel(frame.windowId)
    return { ok: true, filled: 0 }
  } catch {
    return { ok: false, reason: SUGGEST_COPY.openPanel }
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
    // Pages in this browser ask for a held offer only until it goes stale.
    await browser.storage.local
      .set({ [SAVE_OFFER_UNTIL_KEY]: Date.now() + SAVE_OFFER_TTL_MS })
      .catch(() => undefined)
  }
  return null
}

/** The page's half of the save offer. Only a frame on the top page's site may offer. */
function handleSave(req: InlineRequest, frame: Frame): Promise<unknown> | unknown {
  switch (req.type) {
    case 'inline.offerSave':
      return frame.sameSiteAsTop ? holdOffer(req, frame) : null
    case 'inline.pendingSave':
      return frame.sameSiteAsTop ? offers.ticketFor(frame.tabId, frame.origin, Date.now()) : null
    default:
      return undefined
  }
}

async function accounts(frame: Frame): Promise<PickerAccounts> {
  const gate = vaultGate(await desktop.vault({ id: newRequestId(), type: 'status' }))
  if (gate !== 'unlocked') {
    return { state: gate }
  }
  const found = await desktop.vault({ id: newRequestId(), type: 'match', origin: frame.origin })
  const list =
    found.type === 'matches'
      ? found.entries.map((e) => ({ uuid: e.uuid, title: e.title, username: e.username }))
      : []
  return { state: 'ready', site: new URL(frame.origin).hostname, accounts: list }
}

/** The page's frame learns how many logins there are and a ticket, never who they are. */
async function matches(frame: Frame): Promise<InlineMatches> {
  const found = await accounts(frame)
  if (found.state !== 'ready') {
    return found
  }
  const count = found.accounts.length
  return {
    state: 'ready',
    site: found.site,
    count,
    ...(count ? { ticket: pickers.issue(frame, Date.now()) } : {})
  }
}

/**
 * The picker frame's requests. The tab is the one the picker is in, as the browser reports
 * it; the page frame is the one the ticket was issued to.
 */
export async function handlePicker(
  req: PickerRequest,
  sender: browser.Runtime.MessageSender
): Promise<unknown> {
  const tabId = sender.tab?.id
  const frame = tabId === undefined ? null : pickers.frameFor(req.ticket, tabId, Date.now())
  if (!frame) {
    return null
  }
  return req.type === 'picker.accounts' ? accounts(frame) : fill(frame, req.uuid, req.isTrusted)
}

async function fill(frame: Frame, uuid: string, isTrusted: boolean): Promise<FillResult> {
  const values = await itemFor(uuid, frame.origin)
  if ('ok' in values) {
    return values
  }
  return boundFill(
    { tabId: frame.tabId, origin: frame.origin },
    {
      readUrl: async (tabId) => (await browser.tabs.get(tabId)).url,
      send: async () => {
        const reply = (await browser.tabs.sendMessage(
          frame.tabId,
          envelope({
            type: 'autofill.fill',
            isTrusted,
            origin: frame.origin,
            inField: true,
            ...values
          }),
          { frameId: frame.frameId }
        )) as { payload?: FillReply } | undefined
        return reply?.payload ?? { ok: false, reason: 'no_fields' }
      }
    }
  )
}

/** The public-suffix list into the one frame that asked, before a fill there. Runs once a frame. */
async function injectPsl(sender: browser.Runtime.MessageSender): Promise<null> {
  const tabId = sender.tab?.id
  if (tabId !== undefined) {
    await browser.scripting
      .executeScript({ target: { tabId, frameIds: [sender.frameId ?? 0] }, files: ['psl.js'] })
      .catch(() => undefined)
  }
  return null
}

export async function handleInline(
  req: InlineRequest,
  sender: browser.Runtime.MessageSender
): Promise<unknown> {
  if (req.type === 'inline.psl') {
    return injectPsl(sender)
  }
  const frame = frameOf(sender)
  if (!frame) {
    // Not an https page (or loopback): nothing here is ever filled.
    return req.type === 'inline.matches' ? { state: 'ready', site: '', count: 0 } : null
  }
  if (req.type === 'inline.generate') {
    return generateInline(
      { url: sender.url ?? '', topUrl: sender.tab?.url ?? '' },
      {
        vault: (request) => desktop.vault(request),
        savedOptions: async () =>
          (await browser.storage.local.get(SUGGEST_PREFS_KEY))[SUGGEST_PREFS_KEY]
      }
    )
  }
  if (req.type === 'inline.matches') {
    return matches(frame)
  }
  if (req.type === 'inline.fill') {
    return fill(frame, req.uuid, req.isTrusted)
  }
  if (req.type === 'inline.openVault') {
    return openVault(frame, req.isTrusted)
  }
  if (req.type !== 'inline.unlock') {
    return handleSave(req, frame)
  }
  await desktop.vault({ id: newRequestId(), type: 'requestUnlock' })
  return null
}
