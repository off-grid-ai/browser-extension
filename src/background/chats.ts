// Chat sync through the desktop link. A shell (excluded from coverage): merging, caps and
// validation are shared/desktop/merge.ts and shared/chat/library.ts, both tested.
//
// The local library stays the source of what the panel shows (and works offline); the desktop
// is pushed every saved chat and pulled on open, so a chat started in either place shows in
// both lists.

import browser from 'webextension-polyfill'
import { LIBRARY_KEY, parseLibrary, type ChatLibrary } from '@shared/chat/library'
import { mergeLibrary, toDesktopConversation } from '@shared/desktop/merge'
import type { ConversationOrigin } from '@shared/desktop/link'
import { desktop } from './desktop'

const ORIGINS_KEY = 'offgrid.chat-origins.v1'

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
  const merged = mergeLibrary(local.library, await desktop.listConversations())
  const origins = { ...local.origins, ...merged.origins }
  await browser.storage.local.set({ [LIBRARY_KEY]: merged.library, [ORIGINS_KEY]: origins })
  return { library: merged.library, origins }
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
