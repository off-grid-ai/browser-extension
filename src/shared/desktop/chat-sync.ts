// Serialises browser display-cache changes. Desktop owns the transcript; only explicit
// renames and deletes are sent back. The worker owns storage and the panel sends changes.

import {
  deleteChat,
  EMPTY_LIBRARY,
  LIBRARY_KEY,
  parseLibrary,
  renameChat,
  upsertChat,
  type ChatLibrary
} from '../chat/library'
import { fromPersisted, type PersistedTurn } from '../chat/persisted'
import type { Exclusive } from '../storage/lock'
import { type ConversationOrigin, type DesktopLink } from './link'
import { ORIGINS_KEY, mergeLibrary, toDesktopConversation } from './merge'

/** The lock every library change takes, in the worker and the panel alike. */
export const LIBRARY_LOCK = 'offgrid.chat-library'
/** One chat's writes to the desktop, uploads and its delete, one at a time in order. */
const sendLock = (id: string) => `offgrid.chat-send:${id}`

/** One change to the library, as the panel asks for it. */
export type LibraryChange =
  | {
      readonly kind: 'save'
      readonly id: string
      readonly turns: readonly PersistedTurn[]
      readonly at: number
    }
  | { readonly kind: 'rename'; readonly id: string; readonly title: string; readonly at: number }
  | { readonly kind: 'remove'; readonly id: string }
  /** Clears this browser only: the desktop keeps its copies, and a later pull can restore them. */
  | { readonly kind: 'clear' }

/** Apply one cache change. Desktop deletion must succeed before remove is applied. */
export function applyLibraryChange(library: ChatLibrary, change: LibraryChange): ChatLibrary {
  switch (change.kind) {
    case 'save':
      return upsertChat(library, change, change.at)
    case 'rename':
      return renameChat(library, change, change.at)
    case 'remove':
      return deleteChat(library, change.id)
    case 'clear':
      return EMPTY_LIBRARY
  }
}

export const DELETE_CHAT_ERROR =
  'Could not delete the chat from Off Grid AI Desktop. Your chat is still here.'

/** The old key held both hidden chats and queued deletes. Never read or replay it. */
export async function migrateChatCache(store: Pick<ChatStore, 'remove'>): Promise<void> {
  await store.remove(['offgrid.chat-deleted.v1'])
}

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A change from another context, validated and rebuilt. Null when it is not one. */
export function parseLibraryChange(raw: unknown): LibraryChange | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const c = raw as Record<string, unknown>
  switch (c.kind) {
    case 'save': {
      // The stored turn rule, so a change cannot write what storage would refuse to load.
      const turns = fromPersisted({ version: 1, turns: c.turns })
      return isId(c.id) && turns && isTime(c.at)
        ? { kind: 'save', id: c.id, turns, at: c.at }
        : null
    }
    case 'rename':
      return isId(c.id) && typeof c.title === 'string' && isTime(c.at)
        ? { kind: 'rename', id: c.id, title: c.title, at: c.at }
        : null
    case 'remove':
      return isId(c.id) ? { kind: 'remove', id: c.id } : null
    case 'clear':
      return { kind: 'clear' }
    default:
      return null
  }
}

/** The part of browser.storage.local used here: several keys read or written in one call. */
export interface ChatStore {
  get(keys: string[]): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
  remove(keys: string[]): Promise<void>
}

interface ChatSyncDeps {
  readonly store: ChatStore
  readonly desktop: Pick<
    DesktopLink,
    'state' | 'listConversations' | 'putConversation' | 'deleteConversation'
  >
  readonly lock: Exclusive
}

export interface PullResult {
  readonly library: ChatLibrary
  readonly origins: Record<string, ConversationOrigin>
}

interface ChatSync {
  /** Apply one change to the latest library. Resolves to the library it wrote. */
  change(change: LibraryChange): Promise<ChatLibrary>
  /** Tell the desktop about a change just applied. False when there is nothing to tell or no desktop. */
  share(change: LibraryChange): Promise<boolean>
  /** Refresh the display cache from Desktop without uploading cached transcripts. */
  pull(): Promise<PullResult>
}

export function createChatSync({ store, desktop, lock }: ChatSyncDeps): ChatSync {
  const read = async () => {
    await migrateChatCache(store)
    const stored = await store.get([LIBRARY_KEY, ORIGINS_KEY])
    return {
      library: parseLibrary(stored[LIBRARY_KEY]),
      origins: (stored[ORIGINS_KEY] as Record<string, ConversationOrigin> | undefined) ?? {}
    }
  }

  /** The chat as stored now, unless it was deleted here. Never an older copy. */
  const send = (id: string) =>
    lock(sendLock(id), async () => {
      const { library, origins } = await read()
      const chat = library.chats.find((c) => c.id === id)
      if (!chat) {
        return false
      }
      await desktop.putConversation({
        ...toDesktopConversation(chat, origins[id] ?? 'browser'),
        turns: []
      })
      return true
    })

  const paired = async () => (await desktop.state()).paired

  return {
    change: (change) =>
      lock(LIBRARY_LOCK, async () => {
        const { library } = await read()
        if (change.kind === 'remove') {
          try {
            await lock(sendLock(change.id), () => desktop.deleteConversation(change.id))
          } catch {
            throw new Error(DELETE_CHAT_ERROR)
          }
        }
        const next = applyLibraryChange(library, change)
        await store.set({ [LIBRARY_KEY]: next })
        return next
      }),

    async share(change) {
      if (
        change.kind === 'clear' ||
        change.kind === 'save' ||
        change.kind === 'remove' ||
        !(await paired())
      ) {
        return false
      }
      return send(change.id)
    },

    pull: () =>
      lock(LIBRARY_LOCK, async () => {
        const local = await read()
        if (!(await paired())) {
          return local
        }
        // Keep the fetch and cache write in order with a live delete. A stale list must
        // not restore a chat after Desktop has confirmed its deletion.
        const fetched = await desktop.listConversations()
        const merged = mergeLibrary(local.library, fetched)
        const origins = { ...local.origins, ...merged.origins }
        await store.set({ [LIBRARY_KEY]: merged.library, [ORIGINS_KEY]: origins })
        return { library: merged.library, origins }
      })
  }
}
