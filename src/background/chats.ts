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
  DELETED_KEY,
  deletedOnDesktop,
  ORIGINS_KEY,
  parseDeleted,
  planSync,
  rememberDeleted,
  toDesktopConversation,
  withoutDeleted,
  type DeletedChats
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

async function readDeleted(): Promise<DeletedChats> {
  return parseDeleted((await browser.storage.local.get(DELETED_KEY))[DELETED_KEY])
}

/** Delete on the desktop what was deleted here while it was out of reach. */
async function settleDeletes(): Promise<void> {
  const deleted = await readDeleted()
  const results = await Promise.allSettled(
    deleted.pending.map((id) => desktop.deleteConversation(id))
  )
  const done = deleted.pending.filter((_, i) => results[i]!.status === 'fulfilled')
  if (done.length) {
    const latest = await readDeleted()
    await browser.storage.local.set({ [DELETED_KEY]: deletedOnDesktop(latest, done) })
  }
}

export async function pullChats(): Promise<PullResult> {
  if (!(await desktop.state()).paired) {
    return readLocal()
  }
  await settleDeletes()
  const fetched = await desktop.listConversations()
  // Read here, after the desktop answered: a chat deleted meanwhile is already marked.
  const [local, deleted] = await Promise.all([readLocal(), readDeleted()])
  const plan = planSync(local.library, fetched, deleted)
  const origins = { ...local.origins, ...plan.origins }
  await browser.storage.local.set({ [LIBRARY_KEY]: plan.library, [ORIGINS_KEY]: origins })
  // And once more before sending: never send back a chat deleted while this ran.
  const stillDeleted = await readDeleted()
  await Promise.allSettled(
    withoutDeleted(plan.push, stillDeleted).map((chat) =>
      desktop.putConversation(toDesktopConversation(chat, origins[chat.id] ?? 'browser'))
    )
  )
  return { library: plan.library, origins }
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

/** Delete a chat everywhere: remembered here first, so it stays gone even if the desktop is out
 *  of reach now; the desktop copy goes now or at the next sync. */
export async function deleteChat(id: string): Promise<boolean> {
  const deleted = rememberDeleted(await readDeleted(), [id], true)
  await browser.storage.local.set({ [DELETED_KEY]: deleted })
  if (!(await desktop.state()).paired) {
    return false
  }
  await settleDeletes()
  return true
}
