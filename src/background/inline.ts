// The in-field vault (key icon in a login field, LastPass-style), answered for the exact
// frame that asked. A shell, excluded from coverage: the request contract is
// shared/inline/contracts.ts, the vault states are shared/vault/gate.ts, the origin rules are
// shared/autofill/origin.ts, all tested.
//
// The site always comes from the browser's record of the sending frame (sender.url), never
// from the page. The desktop re-checks it before it reveals a password.

import browser from 'webextension-polyfill'
import { originForRequest } from '@shared/autofill/origin'
import { envelope, type FillResult } from '@shared/messaging/contracts'
import type { InlineMatches, InlineRequest } from '@shared/inline/contracts'
import { newRequestId } from '@shared/vault/correlator'
import { vaultGate } from '@shared/vault/gate'
import { desktop } from './desktop'
import { fillRefusalText } from '@shared/vault/copy'
import { itemFor } from './vault'

interface Frame {
  readonly tabId: number
  readonly frameId: number
  readonly origin: string
}

function frameOf(sender: browser.Runtime.MessageSender): Frame | null {
  const origin = originForRequest(sender.url ?? '')
  const tabId = sender.tab?.id
  return origin && tabId !== undefined ? { tabId, frameId: sender.frameId ?? 0, origin } : null
}

async function matches(frame: Frame): Promise<InlineMatches> {
  const gate = vaultGate(await desktop.vault({ id: newRequestId(), type: 'status' }))
  if (gate !== 'unlocked') {
    return { state: gate }
  }
  const found = await desktop.vault({ id: newRequestId(), type: 'match', origin: frame.origin })
  const accounts =
    found.type === 'matches'
      ? found.entries.map((e) => ({ uuid: e.uuid, title: e.title, username: e.username }))
      : []
  return { state: 'ready', site: new URL(frame.origin).hostname, accounts }
}

async function fill(frame: Frame, uuid: string, isTrusted: boolean): Promise<FillResult> {
  const values = await itemFor(uuid, frame.origin)
  if ('ok' in values) {
    return values
  }
  const reply = (await browser.tabs.sendMessage(
    frame.tabId,
    envelope({ type: 'autofill.fill', isTrusted, inField: true, ...values }),
    { frameId: frame.frameId }
  )) as { payload?: { ok: boolean; filled?: number; reason?: string } } | undefined
  const r = reply?.payload
  if (!r) {
    return { ok: false, reason: 'The page did not answer.' }
  }
  return r.ok
    ? { ok: true, filled: r.filled ?? 0 }
    : { ok: false, reason: fillRefusalText(r.reason) }
}

export async function handleInline(
  req: InlineRequest,
  sender: browser.Runtime.MessageSender
): Promise<unknown> {
  const frame = frameOf(sender)
  if (!frame) {
    // Not an https page (or loopback): nothing here is ever filled.
    return req.type === 'inline.matches' ? { state: 'ready', site: '', accounts: [] } : null
  }
  if (req.type === 'inline.matches') {
    return matches(frame)
  }
  if (req.type === 'inline.fill') {
    return fill(frame, req.uuid, req.isTrusted)
  }
  await desktop.vault({ id: newRequestId(), type: 'requestUnlock' })
  return null
}
