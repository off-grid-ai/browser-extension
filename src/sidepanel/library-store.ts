// The chat library — the browser.storage half.
//
// A shell: titles, caps, ordering, validation and migration live in shared/chat/library.ts
// and are unit tested. Excluded from coverage. `storage.local` so chats survive a browser
// restart, which is what anyone expects of a chat history.

import { DELETED_KEY, parseDeleted, rememberDeleted } from '@shared/desktop/merge'
import browser from 'webextension-polyfill'
import {
  deleteChat,
  renameChat,
  EMPTY_LIBRARY,
  LIBRARY_KEY,
  migrateV1,
  parseLibrary,
  upsertChat,
  type ChatLibrary
} from '@shared/chat/library'
import { CONVERSATION_KEY, type PersistedTurn } from '@shared/chat/persisted'
import { ORIGINS_KEY } from '@shared/desktop/merge'
import { rpc } from './rpc'

/** Where each chat started, when the desktop told us. Absent = this browser. */
export type ChatOrigins = Record<string, 'browser' | 'desktop' | 'mobile'>

/** Merge in the desktop's chats (when paired). Resolves to null when there is no desktop. */
export async function pullFromDesktop(): Promise<{
  library: ChatLibrary
  origins: ChatOrigins
} | null> {
  const pulled = await rpc<{ library: unknown; origins: ChatOrigins }>({ type: 'chats.pull' })
  if (!pulled) {
    return null
  }
  current = parseLibrary(pulled.library)
  return { library: current, origins: pulled.origins }
}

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

/**
 * Follow syncs the worker writes (pairing just completed, another panel), so history updates
 * without reopening the panel. Returns the unsubscribe.
 */
export function onLibrarySynced(
  listener: (update: { library?: ChatLibrary; origins?: ChatOrigins }) => void
): () => void {
  const onChange = (changes: Record<string, { newValue?: unknown }>) => {
    const lib = changes[LIBRARY_KEY]
    const org = changes[ORIGINS_KEY]
    if (lib || org) {
      listener({
        ...(lib ? { library: parseLibrary(lib.newValue) } : {}),
        ...(org ? { origins: (org.newValue as ChatOrigins | undefined) ?? {} } : {})
      })
    }
  }
  browser.storage.local.onChanged.addListener(onChange)
  return () => browser.storage.local.onChanged.removeListener(onChange)
}

function mutate(change: (library: ChatLibrary) => ChatLibrary): Promise<ChatLibrary> {
  current = change(current)
  const written = current
  return browser.storage.local
    .set({ [LIBRARY_KEY]: written })
    .then(() => written)
    .catch(() => written)
}

export function saveChat(id: string, turns: readonly PersistedTurn[]): Promise<ChatLibrary> {
  const saved = mutate((library) => upsertChat(library, { id, turns }, Date.now()))
  // Then to the desktop's chat list. Fire and forget: offline or unpaired is fine.
  void saved.then(() => rpc({ type: 'chats.push', id }))
  return saved
}

/** A new title for one chat, here and on the desktop's chat list. A blank title changes nothing. */
export function retitleChat(id: string, title: string): Promise<ChatLibrary> {
  const saved = mutate((library) => renameChat(library, id, title))
  void saved.then(() => rpc({ type: 'chats.push', id }))
  return saved
}

export function removeChat(id: string): Promise<ChatLibrary> {
  void rpc({ type: 'chats.delete', id })
  return mutate((library) => deleteChat(library, id))
}

/** Clears this browser only: the desktop keeps its copies, and they do not sync back here. */
export async function removeAllChats(): Promise<ChatLibrary> {
  const gone = current.chats.map((c) => c.id)
  const stored = await browser.storage.local.get(DELETED_KEY).catch(() => ({}))
  const deleted = rememberDeleted(
    parseDeleted((stored as Record<string, unknown>)[DELETED_KEY]),
    gone,
    false
  )
  await browser.storage.local.set({ [DELETED_KEY]: deleted }).catch(() => undefined)
  return mutate(() => EMPTY_LIBRARY)
}
