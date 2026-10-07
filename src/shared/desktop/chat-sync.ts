// The one owner of the chat library in storage, and its sync with the desktop.
//
// The library is one storage value that the panel's saves and the desktop sync both change.
// Each of them used to read it, decide, and write the whole value back, so a save landing
// between a sync's read and its write was replaced by the sync's older copy. Here every change
// (a saved answer, a new title, a delete, a sync's merge) is read-latest, apply, write, under one
// lock, so each applies to the library as it is now. Sending a chat to the desktop reads the
// latest copy at send time, one send per chat at a time, so the last one sent is the newest.
// The worker is the shell (src/background/chats.ts); the panel sends it changes.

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
import { isConflict, type ConversationOrigin, type DesktopLink } from './link'
import {
  DELETED_KEY,
  deletedOnDesktop,
  markRefused,
  ORIGINS_KEY,
  parseRefused,
  REFUSED_KEY,
  parseDeleted,
  planSync,
  rememberDeleted,
  toDesktopConversation,
  withoutDeleted,
  type DeletedChats
} from './merge'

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
  /** Clears this browser only: the desktop keeps its copies, and they do not sync back here. */
  | { readonly kind: 'clear' }

interface LibraryState {
  readonly library: ChatLibrary
  readonly deleted: DeletedChats
}

/** A change applied to the library and the deleted list as they are now. Pure. */
export function applyLibraryChange(state: LibraryState, change: LibraryChange): LibraryState {
  const { library, deleted } = state
  switch (change.kind) {
    case 'save':
      return { library: upsertChat(library, change, change.at), deleted }
    case 'rename':
      return { library: renameChat(library, change, change.at), deleted }
    case 'remove':
      // Remembered so a sync never brings it back, and queued to delete on the desktop.
      return {
        library: deleteChat(library, change.id),
        deleted: rememberDeleted(deleted, [change.id], true)
      }
    case 'clear':
      return {
        library: EMPTY_LIBRARY,
        deleted: rememberDeleted(
          deleted,
          library.chats.map((c) => c.id),
          false
        )
      }
  }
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
  /** Both ways: the desktop's list merged in, and every local chat it lacks or holds older sent. */
  pull(): Promise<PullResult>
}

export function createChatSync({ store, desktop, lock }: ChatSyncDeps): ChatSync {
  const read = async () => {
    const stored = await store.get([LIBRARY_KEY, ORIGINS_KEY, DELETED_KEY, REFUSED_KEY])
    return {
      library: parseLibrary(stored[LIBRARY_KEY]),
      origins: (stored[ORIGINS_KEY] as Record<string, ConversationOrigin> | undefined) ?? {},
      deleted: parseDeleted(stored[DELETED_KEY]),
      refused: parseRefused(stored[REFUSED_KEY])
    }
  }

  /** Whether the desktop refused this chat's edit, kept for the next sync (merge.ts REFUSED_KEY). */
  const mark = (id: string, isRefused: boolean) =>
    lock(LIBRARY_LOCK, async () => {
      const { refused } = await read()
      if (refused.includes(id) !== isRefused) {
        await store.set({ [REFUSED_KEY]: markRefused(refused, id, isRefused) })
      }
    })

  /** The chat as stored now, unless it was deleted here. Never an older copy. */
  const send = (id: string) =>
    lock(sendLock(id), async () => {
      const { library, origins, deleted } = await read()
      const chat = withoutDeleted(library.chats, deleted).find((c) => c.id === id)
      if (!chat) {
        return false
      }
      try {
        await desktop.putConversation(toDesktopConversation(chat, origins[id] ?? 'browser'))
      } catch (error) {
        if (isConflict(error)) {
          await mark(id, true)
        }
        throw error
      }
      await mark(id, false)
      return true
    })

  /**
   * Delete on the desktop what was deleted here, including while it was out of reach. Each delete
   * takes the chat's send lock, so it lands after any upload of that chat already on its way and
   * stays pending until then: an earlier upload can never bring the chat back on the desktop.
   * Uploads after it read the deleted list and send nothing.
   */
  const settleDeletes = async () => {
    const { deleted } = await read()
    const results = await Promise.allSettled(
      deleted.pending.map((id) => lock(sendLock(id), () => desktop.deleteConversation(id)))
    )
    const done = deleted.pending.filter((_, i) => results[i]!.status === 'fulfilled')
    if (done.length) {
      await lock(LIBRARY_LOCK, async () => {
        const latest = (await read()).deleted
        await store.set({ [DELETED_KEY]: deletedOnDesktop(latest, done) })
      })
    }
  }

  const paired = async () => (await desktop.state()).paired

  return {
    change: (change) =>
      lock(LIBRARY_LOCK, async () => {
        const next = applyLibraryChange(await read(), change)
        await store.set({ [LIBRARY_KEY]: next.library, [DELETED_KEY]: next.deleted })
        return next.library
      }),

    async share(change) {
      if (change.kind === 'clear' || !(await paired())) {
        return false
      }
      if (change.kind === 'remove') {
        await settleDeletes()
        return true
      }
      return send(change.id)
    },

    async pull() {
      if (!(await paired())) {
        const { library, origins } = await read()
        return { library, origins }
      }
      await settleDeletes()
      const fetched = await desktop.listConversations()
      // Planned against the library as it is once the desktop answered, under the lock, so a
      // save or delete made meanwhile is part of what is written.
      const synced = await lock(LIBRARY_LOCK, async () => {
        const local = await read()
        const plan = planSync(local.library, fetched, local)
        const origins = { ...local.origins, ...plan.origins }
        await store.set({ [LIBRARY_KEY]: plan.library, [ORIGINS_KEY]: origins })
        return { plan, origins }
      })
      await Promise.allSettled(synced.plan.push.map((chat) => send(chat.id)))
      return { library: synced.plan.library, origins: synced.origins }
    }
  }
}
