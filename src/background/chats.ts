// Chat sync through the desktop link. A shell (excluded from coverage): merging, caps and
// validation are shared/desktop/merge.ts and shared/chat/library.ts, both tested.
//
// The local library stays the source of what the panel shows (and works offline). A sync runs
// both ways: the desktop's list is merged in, and every local chat it lacks (or holds an
// older copy of) is sent to it. It runs when the panel opens and the moment pairing
// completes; each saved chat is also pushed as it is saved.

import browser from 'webextension-polyfill'
import { LIBRARY_KEY, parseLibrary, type ChatLibrary } from '@shared/chat/library'
import {
  chatsToPush,
  mergeLibrary,
  ORIGINS_KEY,
  toDesktopConversation
} from '@shared/desktop/merge'
import type { ConversationOrigin } from '@shared/desktop/link'
import { desktop } from './desktop'

export interface PullResult {
  readonly library: ChatLibrary
  readonly origins: Record<string, ConversationOrigin>
}

async function readLocal(): Promise<{
  library: ChatLibrary
  origins: Record<string, ConversationOrigin>
}> {
  const stored = await browser.storage.local.get([LIBRARY_KEY, ORIGINS_KEY])
  return {
    library: parseLibrary(stored[LIBRARY_KEY]),
    origins: (stored[ORIGINS_KEY] as Record<string, ConversationOrigin> | undefined) ?? {}
  }
}

export async function pullChats(): Promise<PullResult> {
  const local = await readLocal()
  const state = await desktop.state()
  if (!state.paired) {
    return local
  }
  const remote = await desktop.listConversations()
  const merged = mergeLibrary(local.library, remote)
  const origins = { ...local.origins, ...merged.origins }
  await browser.storage.local.set({ [LIBRARY_KEY]: merged.library, [ORIGINS_KEY]: origins })
  await Promise.allSettled(
    chatsToPush(local.library, remote).map((chat) =>
      desktop.putConversation(toDesktopConversation(chat, origins[chat.id] ?? 'browser'))
    )
  )
  return { library: merged.library, origins }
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

export async function pushChat(id: string): Promise<boolean> {
  const { library, origins } = await readLocal()
  const chat = library.chats.find((c) => c.id === id)
  if (!chat || !(await desktop.state()).paired) {
    return false
  }
  await desktop.putConversation(toDesktopConversation(chat, origins[id] ?? 'browser'))
  return true
}

export async function deleteChat(id: string): Promise<boolean> {
  if (!(await desktop.state()).paired) {
    return false
  }
  await desktop.deleteConversation(id)
  return true
}
