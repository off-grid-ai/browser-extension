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
import { isPaymentFrame } from '@shared/autofill/safety'
import { envelope, type FillResult } from '@shared/messaging/contracts'
import type { InlineAccount, InlineMatches, InlineRequest } from '@shared/inline/contracts'
import {
  PickerTickets,
  type PickerAccounts,
  type PickerKind,
  type PickerRequest
} from '@shared/inline/picker'
import { PANEL_ROUTE_KEY, vaultRouteFor } from '@shared/inline/panel-route'
import { SUGGEST_COPY } from '@shared/inline/view-model'
import { newRequestId } from '@shared/vault/correlator'
import { vaultGate } from '@shared/vault/gate'
import { desktop } from './desktop'
import { openPanel } from './panel'
import { handleSave } from './inline-offers'
import { fillCard, itemFor } from './vault'
import { boundFill, type FillReply } from '@shared/autofill/bound-fill'

interface Frame {
  readonly tabId: number
  readonly frameId: number
  readonly origin: string
  /** The frame is the tab's top page, or on the same site as it. */
  readonly sameSiteAsTop: boolean
  readonly windowId: number | undefined
  /** A card processor's frame, on whatever site: only a card may go into it. */
  readonly payment: boolean
  /** The site of the tab's top page: the one a card is released for. */
  readonly topOrigin: string | null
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
    windowId: sender.tab?.windowId,
    payment: isPaymentFrame(sender.url ?? ''),
    topOrigin: originForRequest(sender.tab?.url ?? '')
  }
}

/** Which page frame each open picker belongs to: the frame it fills, never one it names. */
const pickers = new PickerTickets<Frame & { readonly kind: PickerKind }>(() => crypto.randomUUID())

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

/** Every saved card: a card belongs to no site, so each payment form offers them all. */
async function savedCards(): Promise<InlineAccount[]> {
  const found = await desktop.vault({ id: newRequestId(), type: 'list', kind: 'card' })
  return found.type === 'items'
    ? found.entries.map((e) => ({ uuid: e.uuid, title: e.title, username: e.subtitle }))
    : []
}

async function savedLogins(origin: string): Promise<InlineAccount[]> {
  const found = await desktop.vault({ id: newRequestId(), type: 'match', origin })
  return found.type === 'matches'
    ? found.entries.map((e) => ({ uuid: e.uuid, title: e.title, username: e.username }))
    : []
}

async function accounts(frame: Frame, kind: PickerKind): Promise<PickerAccounts> {
  const gate = vaultGate(await desktop.vault({ id: newRequestId(), type: 'status' }))
  if (gate !== 'unlocked') {
    return { state: gate }
  }
  const list = kind === 'card' ? await savedCards() : await savedLogins(frame.origin)
  return { state: 'ready', site: new URL(frame.origin).hostname, kind, accounts: list }
}

/** The page's frame learns how many logins there are and a ticket, never who they are. */
async function matches(frame: Frame, kind: PickerKind): Promise<InlineMatches> {
  const found = await accounts(frame, kind)
  if (found.state !== 'ready') {
    return found
  }
  const count = found.accounts.length
  return {
    state: 'ready',
    site: found.site,
    count,
    ...(count ? { ticket: pickers.issue({ ...frame, kind }, Date.now()) } : {})
  }
}

const toTopPage = (frame: Frame, payload: unknown): Promise<unknown> =>
  browser.tabs.sendMessage(frame.tabId, envelope(payload), { frameId: 0 }).catch(() => undefined)

/**
 * The saved cards for a card box. Only on the page's own site or in a known card processor's frame,
 * the two places a card may be filled. A processor's frame is the size of its box, so its list is
 * drawn by the page around it.
 */
async function cards(frame: Frame, show: boolean): Promise<InlineMatches> {
  const framed = frame.payment && !frame.sameSiteAsTop
  if (!frame.sameSiteAsTop && !frame.payment) {
    return { state: 'ready', site: '', count: 0 }
  }
  const found = await matches(framed ? { ...frame, frameId: 0 } : frame, 'card')
  if (framed && show) {
    await toTopPage(frame, { type: 'inline.showCards', matches: found })
  }
  return found
}

async function cardsAway(frame: Frame): Promise<null> {
  if (frame.payment) {
    await toTopPage(frame, { type: 'inline.hideCards' })
  }
  return null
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
  if (req.type === 'picker.accounts') {
    return accounts(frame, frame.kind)
  }
  if (frame.kind === 'card') {
    return frame.topOrigin
      ? fillCard(req.uuid, req.isTrusted, { tabId: frame.tabId, origin: frame.topOrigin })
      : null
  }
  return fill(frame, req.uuid, req.isTrusted)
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

const LISTS = new Set<InlineRequest['type']>(['inline.matches', 'inline.cards'])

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
    return LISTS.has(req.type) ? { state: 'ready', site: '', count: 0 } : null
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
    return matches(frame, 'login')
  }
  if (req.type === 'inline.cards') {
    return cards(frame, req.show)
  }
  if (req.type === 'inline.cardsAway') {
    return cardsAway(frame)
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
