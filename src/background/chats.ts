// The worker owns the browser display cache. Desktop supplies the transcript; explicit
// renames and deletes are sent back. A panel save only updates this browser cache.

import browser from 'webextension-polyfill'
import { createChatSync, type LibraryChange, type PullResult } from '@shared/desktop/chat-sync'
import type { ChatLibrary } from '@shared/chat/library'
import { exclusive } from '@shared/storage/lock'
import { desktop } from './desktop'

const sync = createChatSync({
  store: browser.storage.local,
  desktop,
  lock: exclusive(navigator.locks)
})

export function pullChats(): Promise<PullResult> {
  return sync.pull()
}

/** Delete waits for Desktop confirmation. Other changes use the existing sharing path. */
export async function changeChats(change: LibraryChange): Promise<ChatLibrary> {
  const library = await sync.change(change)
  void sync.share(change).catch(() => false)
  if (change.kind === 'save') {
    return pullChats().then(
      (pulled) => pulled.library,
      () => library
    )
  }
  return library
}

let syncedPairing = false

/** Sync once when the link becomes paired; reset when it is not. Called with each state read. */
export function syncOnPairing(paired: boolean): void {
  if (paired && !syncedPairing) {
    syncedPairing = true
    void pullChats().catch(() => {
      syncedPairing = false
    })
  } else if (!paired) {
    syncedPairing = false
  }
}
