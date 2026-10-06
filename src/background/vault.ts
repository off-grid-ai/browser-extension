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
