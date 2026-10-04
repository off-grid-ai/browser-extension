// Vault requests and fills. A shell (excluded from coverage): the protocol, origin rules,
// and the safety gate are shared/vault and shared/autofill, all tested.
//
// The secret path: the panel asks to fill an entry by uuid; the worker asks the DESKTOP to
// reveal it for the active tab's origin (the desktop re-checks the origin), hands the values
// to the content script for one fill behind canFill, and keeps nothing.

import { newRequestId } from '@shared/vault/correlator'
import { originForRequest } from '@shared/autofill/origin'
import type { VaultItem, VaultRequest, VaultResponse } from '@shared/vault/protocol'
import type { FillResult, SiteInfo } from '@shared/messaging/contracts'
import { desktop } from './desktop'
import { messageActiveTab } from './tab-access'

export function vaultRequest(request: VaultRequest): Promise<VaultResponse> {
  return desktop.vault(request)
}

export async function siteInfo(): Promise<SiteInfo> {
  const r = await messageActiveTab<string[]>({ type: 'autofill.scan' })
  if (!r.ok) {
    return { origin: null, forms: [] }
  }
  return { origin: originForRequest(r.tab.url ?? ''), forms: r.value }
}

const DENIED_COPY: Record<string, string> = {
  locked: 'The vault is locked. Unlock it in Off Grid AI Desktop.',
  not_paired: 'Pair this browser with Off Grid AI Desktop first.',
  origin_mismatch: 'That entry is not for this site, so it was not filled.',
  user_rejected: 'Declined in Off Grid AI Desktop.',
  not_found: 'That entry no longer exists.'
}

const REFUSAL_COPY: Record<string, string> = {
  no_matching_form: 'No form on this page fits that entry.',
  insecure_page: 'Not filled: this page is not HTTPS.',
  cross_origin_form_action: 'Not filled: this form sends to a different site.',
  field_covered: 'Not filled: something on the page is covering the field.'
}

function denied(res: VaultResponse): FillResult {
  const reason =
    res.type === 'denied' ? res.reason : res.type === 'error' ? res.message : 'unexpected'
  return { ok: false, reason: DENIED_COPY[reason] ?? `Not filled (${reason}).` }
}

/** The values to fill: logins via `reveal` (origin-checked), cards and addresses via `get`. */
async function itemFor(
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

async function fill(request: Parameters<typeof messageActiveTab>[0]): Promise<FillResult> {
  const r = await messageActiveTab<{ ok: boolean; filled?: number; reason?: string }>(request)
  if (!r.ok) {
    return { ok: false, reason: r.reason }
  }
  return r.value.ok
    ? { ok: true, filled: r.value.filled ?? 0 }
    : { ok: false, reason: REFUSAL_COPY[r.value.reason ?? ''] ?? `Not filled (${r.value.reason}).` }
}

export async function fillFromVault(uuid: string, isTrusted: boolean): Promise<FillResult> {
  const site = await siteInfo()
  if (!site.origin) {
    return { ok: false, reason: 'This page cannot be filled (not HTTPS, or no access to the tab).' }
  }
  const values = await itemFor(uuid, site.origin)
  if ('ok' in values) {
    return values
  }
  return fill({ type: 'autofill.fill', isTrusted, ...values })
}

export function fillPassword(password: string, isTrusted: boolean): Promise<FillResult> {
  return fill({ type: 'autofill.newPassword', password, isTrusted })
}
