// Vault requests and fills. A shell (excluded from coverage): the protocol, origin rules,
// and the safety gate are shared/vault and shared/autofill, all tested.
//
// The secret path: the panel asks to fill an entry by uuid; the worker asks the DESKTOP to
// reveal it for the active tab's origin (the desktop re-checks the origin), hands the values
// to the content script for one fill behind canFill, and keeps nothing.

import type browser from 'webextension-polyfill'
import { newRequestId } from '@shared/vault/correlator'
import { originForRequest } from '@shared/autofill/origin'
import { fillRefusalText, refusalText } from '@shared/vault/copy'
import type { VaultItem, VaultRequest, VaultResponse } from '@shared/vault/protocol'
import type { FillResult, SiteInfo } from '@shared/messaging/contracts'
import { DEFAULT_RANDOM } from '@shared/vault/generator-options'
import { desktop } from './desktop'
import { messageActiveTab, messageTab } from './tab-access'

export function vaultRequest(request: VaultRequest): Promise<VaultResponse> {
  return desktop.vault(request)
}

export async function siteInfo(): Promise<SiteInfo> {
  const { origin, forms } = await scanActiveTab()
  return { origin, forms }
}

async function scanActiveTab(): Promise<SiteInfo & { tab?: browser.Tabs.Tab }> {
  const r = await messageActiveTab<string[]>({ type: 'autofill.scan' })
  if (!r.ok) {
    return { origin: null, forms: [] }
  }
  return { origin: originForRequest(r.tab.url ?? ''), forms: r.value, tab: r.tab }
}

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
  if (got.item.kind !== 'login') {
    return { item: got.item }
  }
  const revealed = await desktop.vault({ id: newRequestId(), type: 'reveal', uuid, origin })
  if (revealed.type !== 'credential') {
    return denied(revealed)
  }
  const item: VaultItem = { ...got.item, username: revealed.username, password: revealed.password }
  return revealed.totp ? { item, totp: revealed.totp } : { item }
}

async function fill(
  request: Parameters<typeof messageActiveTab>[0],
  tab?: browser.Tabs.Tab
): Promise<FillResult> {
  type Reply = { ok: boolean; filled?: number; reason?: string }
  const r = tab ? await messageTab<Reply>(tab, request) : await messageActiveTab<Reply>(request)
  if (!r.ok) {
    return { ok: false, reason: r.reason }
  }
  return r.value.ok
    ? { ok: true, filled: r.value.filled ?? 0 }
    : { ok: false, reason: fillRefusalText(r.value.reason) }
}

export async function fillFromVault(uuid: string, isTrusted: boolean): Promise<FillResult> {
  // Bound to the tab and site the password is asked for: the user may switch tabs, or the tab
  // may change site, while the desktop answers.
  const site = await scanActiveTab()
  if (!site.origin || !site.tab) {
    return { ok: false, reason: 'This page cannot be filled (not HTTPS, or no access to the tab).' }
  }
  const values = await itemFor(uuid, site.origin)
  if ('ok' in values) {
    return values
  }
  return fill({ type: 'autofill.fill', isTrusted, origin: site.origin, ...values }, site.tab)
}

export function fillPassword(password: string, isTrusted: boolean): Promise<FillResult> {
  return fill({ type: 'autofill.newPassword', password, isTrusted })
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
    return { ok: false, reason: 'This page cannot be filled (not HTTPS, or no access to the tab).' }
  }
  const generated = await desktop.vault({
    id: newRequestId(),
    type: 'generatePassword',
    spec: { mode: 'random', ...DEFAULT_RANDOM }
  })
  if (generated.type !== 'password') {
    return { ok: false, reason: refusalText(generated, 'Unlock the vault in Desktop first.') }
  }
  type Reply = { ok: boolean; filled?: number; reason?: string; username?: string }
  const { password } = generated
  const r = await messageTab<Reply>(site.tab, { type: 'autofill.newPassword', password, isTrusted })
  if (!r.ok || !r.value.ok) {
    return { ok: false, reason: r.ok ? fillRefusalText(r.value.reason) : r.reason }
  }
  const saved = await desktop.vault({
    id: newRequestId(),
    type: 'saveLogin',
    origin: site.origin,
    username: r.value.username ?? '',
    password
  })
  return saved.type === 'saved'
    ? { ok: true, filled: r.value.filled ?? 0 }
    : {
        ok: false,
        reason: `Filled, but the vault did not save it (${refusalText(saved, 'no reason given')}). Do not submit until it is saved.`
      }
}
