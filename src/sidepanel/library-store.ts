// The chat library — the browser.storage half.
//
// A shell: titles, caps, ordering, validation and migration live in shared/chat/library.ts
// and are unit tested. Excluded from coverage. `storage.local` so chats survive a browser
// restart, which is what anyone expects of a chat history.

import browser from 'webextension-polyfill'
import {
  deleteChat,
  EMPTY_LIBRARY,
  LIBRARY_KEY,
  migrateV1,
  parseLibrary,
  upsertChat,
  type ChatLibrary
} from '@shared/chat/library'
import { CONVERSATION_KEY, type PersistedTurn } from '@shared/chat/persisted'

export async function loadLibrary(): Promise<ChatLibrary> {
  try {
    const stored = await browser.storage.local.get([LIBRARY_KEY, CONVERSATION_KEY])
    const library = parseLibrary(stored[LIBRARY_KEY])
    if (stored[CONVERSATION_KEY] === undefined) {
      current = library
      return library
    }
    // One-time upgrade from the single-conversation v1 store.
    const migrated = migrateV1(library, stored[CONVERSATION_KEY], crypto.randomUUID())
    await browser.storage.local.set({ [LIBRARY_KEY]: migrated })
    await browser.storage.local.remove(CONVERSATION_KEY)
    current = migrated
    return migrated
  } catch {
    // A storage failure must never stop the panel from opening.
    return EMPTY_LIBRARY
  }
}

// The library is kept in memory and every change is written with ONE storage call, issued
// synchronously. A read-then-write lost the last turn when the panel closed between the two
// (an e2e caught it closing right after an answer arrived): the write never got dispatched.
// Another panel's writes arrive through onChanged, so the cache does not go stale.
let current: ChatLibrary = EMPTY_LIBRARY

browser.storage.local.onChanged.addListener((changes) => {
  const change = changes[LIBRARY_KEY]
  if (change) {
    current = parseLibrary(change.newValue)
  }
})

function mutate(change: (library: ChatLibrary) => ChatLibrary): Promise<ChatLibrary> {
  current = change(current)
  const written = current
  return browser.storage.local
    .set({ [LIBRARY_KEY]: written })
    .then(() => written)
    .catch(() => written)
}

export function saveChat(id: string, turns: readonly PersistedTurn[]): Promise<ChatLibrary> {
  return mutate((library) => upsertChat(library, { id, turns }, Date.now()))
}

export function removeChat(id: string): Promise<ChatLibrary> {
  return mutate((library) => deleteChat(library, id))
}

export function removeAllChats(): Promise<ChatLibrary> {
  return mutate(() => EMPTY_LIBRARY)
}
