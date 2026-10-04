// Content script — injected programmatically by the worker under `activeTab`, never
// declared in the manifest (see scripts/manifest.shared.mjs for why). Once the user grants
// all-sites access it is also registered for every page (background/inline-register.ts), so
// the in-field vault can show without a click first.
//
// A SHELL by design: it extracts text and replies. It has no network access and must never
// import src/shared/gateway/** — enforced by eslint (`contextBoundaries`) and by the import
// graph (.dependency-cruiser.cjs). Excluded from coverage; covered by e2e. The extraction
// rules themselves live in shared/extract/page-text.ts, unit tested against jsdom.

import browser from 'webextension-polyfill'
import { extractPage } from '@shared/extract/page-text'
import { envelope, parseRequest } from '@shared/messaging/contracts'
import { formatSnapshot, performAction, snapshotPage } from '@shared/agent/snapshot'
import { fillItem, fillNewPassword, scanForms } from '@shared/autofill/fill'
import { startInlineVault } from './inline'

// The worker re-injects on every request rather than tracking which tabs are primed, so
// this guard is what keeps a second injection from stacking a second listener and replying
// twice to the same message.
const FLAG = '__offgridContentReady'
const self_ = globalThis as unknown as Record<string, boolean>

if (!self_[FLAG]) {
  self_[FLAG] = true

  // The key icon in sign-in fields. Web pages only.
  if (/^https?:$/.test(location.protocol)) {
    startInlineVault()
  }

  browser.runtime.onMessage.addListener(async (raw: unknown) => {
    const req = parseRequest(raw)
    if (req?.type === 'agent.snapshot') {
      const snapshot = snapshotPage(document)
      return envelope({ text: formatSnapshot(snapshot), title: snapshot.title })
    }
    if (req?.type === 'agent.act') {
      return envelope(performAction(document, req.action))
    }
    // Fills are only ever asked for by the worker after a click in extension UI; the trigger
    // is a user action and the click's isTrusted rides along to the safety gate.
    if (req?.type === 'autofill.fill') {
      const options = { trigger: 'user-action' as const, isTrusted: req.isTrusted }
      return envelope(
        fillItem(document, req.item, req.totp ? { ...options, totp: req.totp } : options)
      )
    }
    if (req?.type === 'autofill.newPassword') {
      return envelope(
        fillNewPassword(document, req.password, {
          trigger: 'user-action',
          isTrusted: req.isTrusted
        })
      )
    }
    if (req?.type === 'autofill.scan') {
      return envelope(scanForms(document))
    }
    if (req?.type !== 'pageText') {
      return undefined
    }

    const page = extractPage(document)
    return envelope({
      ok: true,
      title: page.title,
      url: page.url,
      text: page.text,
      truncated: page.truncated
    })
  })
}
