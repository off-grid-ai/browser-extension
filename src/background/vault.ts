// Vault requests and fills. A shell (excluded from coverage): the protocol, origin rules,
// and the safety gate are shared/vault and shared/autofill, all tested.
//
// The secret path: the panel asks to fill an entry by uuid; the worker asks the DESKTOP to
// reveal it for the active tab's origin (the desktop re-checks the origin), hands the values
// to the content script for one fill behind canFill, and keeps nothing.

import browser from 'webextension-polyfill'
import { newRequestId } from '@shared/vault/correlator'
import { originForRequest } from '@shared/autofill/origin'
import { refusalText } from '@shared/vault/copy'
import { siteProblem } from '@shared/vault/site-problem'
import { mergeCards, parseSubmittedCard } from '@shared/vault/card'
import type { SubmittedCard, VaultItem, VaultRequest, VaultResponse } from '@shared/vault/protocol'
import { envelope } from '@shared/messaging/contracts'
import type { FillResult, SiteInfo } from '@shared/messaging/contracts'
import { DEFAULT_RANDOM } from '@shared/vault/generator-options'
import { desktop } from './desktop'
import { boundFill, type FillReply, type FillTarget } from '@shared/autofill/bound-fill'
import { messageActiveTab, messageTab } from './tab-access'

export function vaultRequest(request: VaultRequest): Promise<VaultResponse> {
  return desktop.vault(request)
}

export async function siteInfo(tabId?: number): Promise<SiteInfo> {
  const { origin, forms, problem } = await scanActiveTab(tabId)
  return { origin, forms, ...(problem ? { problem } : {}) }
}

async function scanActiveTab(tabId?: number): Promise<SiteInfo & { tab?: browser.Tabs.Tab }> {
  const r =
    tabId === undefined
      ? await messageActiveTab<string[]>({ type: 'autofill.scan' })
      : await messageTab<string[]>(await browser.tabs.get(tabId), { type: 'autofill.scan' })
  if (!r.ok) {
    return { origin: null, forms: [], problem: siteProblem(r) ?? { text: r.reason } }
  }
  const origin = originForRequest(r.tab.url ?? '')
  const problem = siteProblem({ ok: true, origin })
  return { origin, forms: r.value, tab: r.tab, ...(problem ? { problem } : {}) }
}

/** A page that cannot be filled, in the scan's own words. */
const notFillable = (site: SiteInfo): FillResult => ({
  ok: false,
  reason: site.problem?.text ?? 'This page cannot be filled.'
})

function denied(res: VaultResponse): FillResult {
  return { ok: false, reason: refusalText(res, 'Not filled.') }
}

/** The values to fill: logins via `reveal` (origin-checked), cards and addresses via `get`. */
export async function itemFor(
  uuid: string,
  origin: string
): Promise<{ item: VaultItem; totp?: string } | FillResult> {
  const got = await desktop.vault({ id: newRequestId(), type: 'get', uuid })
  if (got.type !== 'item') {
    return denied(got)
  }
  if (got.item.kind !== 'login' && got.item.kind !== 'authenticator') {
    return { item: got.item }
  }
  const revealed = await desktop.vault({ id: newRequestId(), type: 'reveal', uuid, origin })
  if (revealed.type !== 'credential') {
    return denied(revealed)
  }
  const item: VaultItem =
    got.item.kind === 'authenticator'
      ? got.item
      : { ...got.item, username: revealed.username, password: revealed.password }
  return revealed.totp ? { item, totp: revealed.totp } : { item }
}

async function askFrame(
  tabId: number,
  frameId: number,
  request: Parameters<typeof messageTab>[1]
): Promise<FillReply> {
  const reply = await browser.tabs.sendMessage(tabId, envelope(request), { frameId })
  return (
    (reply as { payload?: FillReply } | undefined)?.payload ?? {
      ok: false,
      reason: 'no_fields'
    }
  )
}

/** The tab's other frames, each with the content script loaded. None when they cannot be reached. */
async function subframes(tabId: number): Promise<number[]> {
  try {
    const loaded = await browser.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['content.js']
    })
    return loaded.map((result) => result.frameId).filter((frameId) => frameId !== 0)
  } catch {
    return []
  }
}

/**
 * The page's own frame first. A card also goes to the page's other frames: Stripe and the other
 * card processors keep the card boxes in a frame of their own (one frame, or one per box), so the
 * top page alone has nowhere to put it. Each frame's gate decides for itself (safety.ts).
 */
async function sendFill(
  target: FillTarget,
  request: Parameters<typeof messageTab>[1]
): Promise<FillReply> {
  const top = await askFrame(target.tabId, 0, request)
  if (request.type !== 'autofill.fill' || request.item.kind !== 'card') {
    return top
  }
  const replies = [top]
  for (const frameId of await subframes(target.tabId)) {
    replies.push(
      await askFrame(target.tabId, frameId, request).catch(() => ({ ok: false }) as FillReply)
    )
  }
  const filled = replies.filter((reply) => reply.ok)
  if (filled.length === 0) {
    return top
  }
  return { ...filled[0]!, filled: filled.reduce((sum, reply) => sum + (reply.filled ?? 0), 0) }
}

/** Load the content script in the tab's top frame; a loaded script ignores the second load. */
export const prepare = (tabId: number) =>
  browser.scripting.executeScript({ target: { tabId }, files: ['content.js'] })

const readUrl = async (tabId: number) => (await browser.tabs.get(tabId)).url

async function fill(
  request: Parameters<typeof messageTab>[1],
  target: FillTarget
): Promise<FillResult> {
  return boundFill(target, { prepare, readUrl, send: () => sendFill(target, request) })
}

/**
 * A card picked in the in-field list: into the page it was picked on, and the card processors'
 * frames in it. Bound to that page, as a login is to its site.
 */
export async function fillCard(
  uuid: string,
  isTrusted: boolean,
  target: FillTarget
): Promise<FillResult> {
  const values = await itemFor(uuid, target.origin)
  if ('ok' in values) {
    return values
  }
  return values.item.kind === 'card'
    ? fill(
        {
          type: 'autofill.fill',
          isTrusted,
          origin: target.origin,
          inField: true,
          item: values.item
        },
        target
      )
    : { ok: false, reason: refusalText(null, 'Not filled.') }
}

/** The card typed into the processors' frames of this page, box by box. Read once, on payment. */
export async function readFramedCard(tabId: number): Promise<SubmittedCard> {
  const pieces: SubmittedCard[] = []
  for (const frameId of await subframes(tabId)) {
    const reply = await browser.tabs
      .sendMessage(tabId, envelope({ type: 'autofill.readCard' }), { frameId })
      .catch(() => undefined)
    const piece = parseSubmittedCard((reply as { payload?: unknown } | undefined)?.payload)
    if (piece) {
      pieces.push(piece)
    }
  }
  return mergeCards(pieces)
}

export async function fillFromVault(
  uuid: string,
  isTrusted: boolean,
  tabId?: number
): Promise<FillResult> {
  // Bound to the tab and site the password is asked for: the user may switch tabs, or the tab
  // may change site, while the desktop answers.
  const site = await scanActiveTab(tabId)
  if (!site.origin || !site.tab) {
    return notFillable(site)
  }
  const values = await itemFor(uuid, site.origin)
  if ('ok' in values) {
    return values
  }
  return fill(
    { type: 'autofill.fill', isTrusted, origin: site.origin, ...values },
    { tabId: site.tab.id!, origin: site.origin }
  )
}

export function fillPassword(
  password: string,
  isTrusted: boolean,
  target: FillTarget
): Promise<FillResult> {
  return fill({ type: 'autofill.newPassword', password, isTrusted, origin: target.origin }, target)
}

/**
 * A sign-up form waiting on a new password, done on one click: Desktop's vault generates it,
 * the page's new-password fields get it, and the vault saves the login for this site. Filled
 * first, so the vault never keeps a password the page did not take; a failed save is said
 * before the user submits. The model that may be driving the tab never sees the password.
 */
export async function fillNewLogin(isTrusted: boolean): Promise<FillResult> {
  const site = await scanActiveTab()
  if (!site.origin || !site.tab) {
    return notFillable(site)
  }
  const generated = await desktop.vault({
    id: newRequestId(),
    type: 'generatePassword',
    spec: { mode: 'random', ...DEFAULT_RANDOM }
  })
  if (generated.type !== 'password') {
    return { ok: false, reason: refusalText(generated, 'Unlock the vault in Desktop first.') }
  }
  const { password } = generated
  const target = { tabId: site.tab.id!, origin: site.origin }
  return boundFill(target, {
    prepare,
    readUrl,
    send: () =>
      sendFill(target, {
        type: 'autofill.newPassword',
        password,
        isTrusted,
        origin: target.origin
      }),
    save: async (reply) => {
      const saved = await desktop.vault({
        id: newRequestId(),
        type: 'saveLogin',
        origin: reply.origin,
        username: reply.username ?? '',
        password
      })
      return saved.type === 'saved'
        ? { ok: true, filled: reply.filled ?? 0 }
        : {
            ok: false,
            reason: `Filled, but the vault did not save it (${refusalText(saved, 'no reason given')}). Do not submit until it is saved.`
          }
    }
  })
}
