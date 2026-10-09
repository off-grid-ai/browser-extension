// Chat sync through the desktop link, and the one owner of library changes. A shell (excluded
// from coverage): applying changes, the sync, merging, caps and validation are
// shared/desktop/chat-sync.ts, shared/desktop/merge.ts and shared/chat/library.ts, all tested.
//
// The local library stays the source of what the panel shows (and works offline). A sync runs
// both ways: the desktop's list is merged in, and every local chat it lacks (or holds an
// older copy of) is sent to it. It runs when the panel opens and the moment pairing
// completes; each saved chat is also sent as it is saved.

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

/** Apply the panel's change to the latest library, then tell the desktop. Fire and forget there:
 *  offline or unpaired is fine, and a delete waits for the next sync. */
export async function changeChats(change: LibraryChange): Promise<ChatLibrary> {
  const library = await sync.change(change)
  void sync.share(change).catch(() => false)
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
