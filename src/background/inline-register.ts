// Puts the in-field vault on every page, but only once the user has granted all-sites access
// (the one-time grant in the panel). Without it the script still runs on a page after a click,
// as before. Re-checked whenever access is granted or revoked. A shell, excluded from coverage.

import browser from 'webextension-polyfill'
import { ALL_SITES } from '@shared/bridge/task-access'

const ID = 'offgrid-inline'

async function sync(): Promise<void> {
  const granted = await browser.permissions.contains(ALL_SITES)
  const [current] = await browser.scripting.getRegisteredContentScripts({ ids: [ID] })
  // An install from before document_start was registered at document_idle: re-register it.
  if (current && current.runAt !== 'document_start') {
    await browser.scripting.unregisterContentScripts({ ids: [ID] })
  }
  const registered = current?.runAt === 'document_start'
  if (granted && !registered) {
    await browser.scripting.registerContentScripts([
      {
        id: ID,
        matches: ['<all_urls>'],
        js: ['content.js'],
        runAt: 'document_start',
        allFrames: true
      }
    ])
  } else if (!granted && registered) {
    await browser.scripting.unregisterContentScripts({ ids: [ID] })
  }
}

export function registerInlineVault(): void {
  const resync = () => void sync().catch(() => undefined)
  resync()
  browser.permissions.onAdded.addListener(resync)
  browser.permissions.onRemoved.addListener(resync)
}
