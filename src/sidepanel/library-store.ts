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
      return library
    }
    // One-time upgrade from the single-conversation v1 store.
    const migrated = migrateV1(library, stored[CONVERSATION_KEY], crypto.randomUUID())
    await browser.storage.local.set({ [LIBRARY_KEY]: migrated })
    await browser.storage.local.remove(CONVERSATION_KEY)
    return migrated
  } catch {
    // A storage failure must never stop the panel from opening.
    return EMPTY_LIBRARY
  }
}

// Writes are serialized through one promise chain. Two settles in quick succession would
// otherwise read the same snapshot and the second write would drop the first.
let queue: Promise<unknown> = Promise.resolve()

function mutate(change: (library: ChatLibrary) => ChatLibrary): Promise<ChatLibrary> {
  const next = queue.then(async () => {
    const stored = await browser.storage.local.get(LIBRARY_KEY)
    const updated = change(parseLibrary(stored[LIBRARY_KEY]))
    await browser.storage.local.set({ [LIBRARY_KEY]: updated })
    return updated
  })
  queue = next.catch(() => undefined)
  return next.catch(() => EMPTY_LIBRARY)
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
