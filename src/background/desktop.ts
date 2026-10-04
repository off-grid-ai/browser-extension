// The one desktop link the worker uses. Today the stub (shared/desktop/stub-link.ts), which
// behaves like Off Grid AI Desktop; when the sync transport exists (docs/SYNC_BRIDGE.md) this
// is the single line that changes. A shell, excluded from coverage.

import browser from 'webextension-polyfill'
import { createStubLink } from '@shared/desktop/stub-link'
import type { DesktopLink, KeyValueStore } from '@shared/desktop/link'

const storage: KeyValueStore = {
  get: async (key) => (await browser.storage.local.get(key))[key],
  set: (key, value) => browser.storage.local.set({ [key]: value })
}

export const desktop: DesktopLink = createStubLink(storage, Date.now, {
  deviceName: 'This browser'
})
