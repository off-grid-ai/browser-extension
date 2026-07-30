// Content script — injected programmatically by the worker under `activeTab`, never
// declared in the manifest (see scripts/manifest.shared.mjs for why).
//
// A SHELL by design: it extracts text and renders results. It has no network access and
// must never import src/shared/gateway/** — enforced by eslint (`contextBoundaries`) and
// by the import graph (.dependency-cruiser.cjs). Excluded from coverage; covered by e2e.

import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'

export function selectionOrNothing(): string {
  return window.getSelection()?.toString() ?? ''
}

browser.runtime.onMessage.addListener(async () => {
  return envelope({ type: 'pageText', text: selectionOrNothing() })
})
