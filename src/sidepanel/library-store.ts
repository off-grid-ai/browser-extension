// The chat library — the browser.storage half.
//
// A shell: titles, caps, ordering, validation and migration live in shared/chat/library.ts,
// and applying a change is the worker's (shared/desktop/chat-sync.ts), all unit tested.
// Excluded from coverage. `storage.local` so chats survive a browser
// restart, which is what anyone expects of a chat history.

import browser from 'webextension-polyfill'
import {
  EMPTY_LIBRARY,
  LIBRARY_KEY,
  migrateV1,
  parseLibrary,
  type ChatLibrary
} from '@shared/chat/library'
import {
  DELETE_CHAT_ERROR,
  LIBRARY_LOCK,
  migrateChatCache,
  type LibraryChange
} from '@shared/desktop/chat-sync'
import { exclusive } from '@shared/storage/lock'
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

const lock = exclusive(navigator.locks)

export async function loadLibrary(): Promise<ChatLibrary> {
  try {
    // Under the library lock: the one-time upgrade writes the library, and must not overwrite a
    // change the worker is making.
    current = await lock(LIBRARY_LOCK, async () => {
      await migrateChatCache(browser.storage.local)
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
    })
    return current
  } catch {
    // A storage failure must never stop the panel from opening.
    return EMPTY_LIBRARY
  }
}

// The last library this panel knows: what it loaded, what the worker answered, and every write
// any context makes (onChanged), so what the panel returns is never older than storage.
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

/**
 * Every change goes to the worker, the library's one owner, which applies it to the latest
 * stored library under the library lock (shared/desktop/chat-sync.ts) and then tells the
 * desktop. Never a write of this panel's copy: that copy can be older than storage, and writing
 * it replaced a sync's result or a newer save. The message leaves in this call, synchronously, so
 * a panel closed right after an answer arrived still has it saved.
 */
function applyInWorker(libraryChange: LibraryChange): Promise<ChatLibrary> {
  return rpc<unknown>({ type: 'chats.change', change: libraryChange }).then((written) => {
    if (written === null && libraryChange.kind === 'remove') {
      throw new Error(DELETE_CHAT_ERROR)
    }
    if (written !== null) {
      current = parseLibrary(written)
    }
    return current
  })
}

export function saveChat(id: string, turns: readonly PersistedTurn[]): Promise<ChatLibrary> {
  return applyInWorker({ kind: 'save', id, turns, at: Date.now() })
}

/** A new title for one chat, here and on the desktop's chat list. A blank title changes nothing. */
export function retitleChat(id: string, title: string): Promise<ChatLibrary> {
  return applyInWorker({ kind: 'rename', id, title, at: Date.now() })
}

export function removeChat(id: string): Promise<ChatLibrary> {
  return applyInWorker({ kind: 'remove', id })
}

/** Clears this browser only: the desktop keeps its copies, and a later pull can restore them. */
export function clearChatCache(): Promise<ChatLibrary> {
  return applyInWorker({ kind: 'clear' })
}
