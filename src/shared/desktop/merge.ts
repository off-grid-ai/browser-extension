// Merging the desktop's conversations into the extension's chat library.
//
// The library (src/shared/chat/library.ts) stays the extension's source of truth for what
// the panel shows; this folds the desktop's list into it. Union by id, the newer
// `updatedAt` wins (the local copy on a tie, since it is the one being edited), and the
// library's caps still hold. StoredChat has no origin field and library.ts is not changed
// for it, so origins come back in a separate map keyed by chat id.

import {
  parseLibrary,
  MAX_CHATS,
  MAX_LIBRARY_CHARS,
  type ChatLibrary,
  type StoredChat
} from '../chat/library'
import { MAX_STORED_CHARS, MAX_STORED_TURNS, type PersistedTurn } from '../chat/persisted'
import { CONVERSATION_ORIGINS, type ConversationOrigin, type DesktopConversation } from './link'

/** Storage key for where each chat started. Written by the worker, read by the panel. */
export const ORIGINS_KEY = 'offgrid.chat-origins.v1'

export interface MergeResult {
  readonly library: ChatLibrary
  /** Where each chat in `library` started. Chats only ever seen locally are 'browser'. */
  readonly origins: Record<string, ConversationOrigin>
}

export function isConversationOrigin(v: unknown): v is ConversationOrigin {
  return CONVERSATION_ORIGINS.some((o) => o === v)
}

/** The library's per-chat turn rules: the newest MAX_STORED_TURNS, each capped in length. */
export function trimTurns(turns: readonly PersistedTurn[]): PersistedTurn[] {
  return turns
    .slice(-MAX_STORED_TURNS)
    .map((t) =>
      t.content.length > MAX_STORED_CHARS
        ? { ...t, content: t.content.slice(0, MAX_STORED_CHARS) }
        : t
    )
}

function chatChars(chat: { readonly turns: readonly PersistedTurn[] }): number {
  return chat.turns.reduce(
    (n, t) => n + t.content.length + (t.image?.length ?? 0) + (t.reasoning?.length ?? 0),
    0
  )
}

/**
 * The library's caps (MAX_CHATS, MAX_LIBRARY_CHARS), same rule as library.ts: drop the
 * oldest until both fit, always keeping the newest. Input must be newest first.
 */
export function capChats<T extends { readonly turns: readonly PersistedTurn[] }>(
  chats: readonly T[]
): T[] {
  const out: T[] = []
  let total = 0
  for (const chat of chats.slice(0, MAX_CHATS)) {
    total += chatChars(chat)
    if (out.length > 0 && total > MAX_LIBRARY_CHARS) {
      break
    }
    out.push(chat)
  }
  return out
}

/**
 * Validate one conversation from an untrusted source (storage, or the sync wire later).
 * Reuses the library's chat validator so there is one rule for what a stored chat is.
 */
export function parseConversation(raw: unknown): DesktopConversation | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const origin = (raw as { origin?: unknown }).origin
  const chat = parseLibrary({ version: 2, chats: [raw] }).chats[0]
  if (chat === undefined || !isConversationOrigin(origin)) {
    return null
  }
  return { ...chat, turns: trimTurns(chat.turns), origin }
}

export function toDesktopConversation(
  chat: StoredChat,
  origin: ConversationOrigin
): DesktopConversation {
  return {
    id: chat.id,
    title: chat.title,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    origin,
    // What the desktop's chat list holds, as before: the display details stay in the browser.
    turns: chat.turns.map((t) => ({
      role: t.role,
      content: t.content,
      ...(t.image ? { image: t.image } : {})
    }))
  }
}

/**
 * The desktop's turns, keeping what only this browser stores. The desktop keeps role and content
 * (toDesktopConversation), so a turn it also has, at the same place with the same role and
 * content, keeps its browser-only fields: a generated image, a screenshot, reasoning, steps.
 * Without this an image-only answer came back from the desktop as an empty turn.
 */
function withLocalDetails(
  theirs: readonly PersistedTurn[],
  mine: readonly PersistedTurn[] = []
): PersistedTurn[] {
  return theirs.map((t, i) => {
    const own = mine[i]
    return own && own.role === t.role && own.content === t.content ? { ...t, ...own } : t
  })
}

function toStoredChat(c: DesktopConversation, mine?: StoredChat): StoredChat {
  return {
    id: c.id,
    title: c.title,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    turns: withLocalDetails(c.turns, mine?.turns)
  }
}

/**
 * Union of the local library and the desktop's list. Pure; neither input is modified.
 * `refused`: chats whose local edit the desktop refused (REFUSED_KEY). Their local copy stays,
 * whatever the desktop holds, until the desktop takes it.
 */
export function mergeLibrary(
  local: ChatLibrary,
  remote: readonly DesktopConversation[],
  refused: readonly string[] = []
): MergeResult {
  const byId = new Map<string, StoredChat>(local.chats.map((c) => [c.id, c]))
  const remoteOrigin = new Map<string, ConversationOrigin>()
  for (const raw of remote) {
    const c = parseConversation(raw)
    if (c === null) {
      continue
    }
    remoteOrigin.set(c.id, c.origin)
    const mine = byId.get(c.id)
    if (mine === undefined || (c.updatedAt > mine.updatedAt && !refused.includes(c.id))) {
      byId.set(c.id, toStoredChat(c, mine))
    }
  }
  const chats = capChats([...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt))
  const origins: Record<string, ConversationOrigin> = {}
  for (const c of chats) {
    origins[c.id] = remoteOrigin.get(c.id) ?? 'browser'
  }
  return { library: { version: 2, chats }, origins }
}

/**
 * The local chats the desktop should receive: ones it does not have, and ones edited here
 * since its copy. The other half of a two-way sync with mergeLibrary. Pure.
 */
export function chatsToPush(
  local: ChatLibrary,
  remote: readonly DesktopConversation[],
  refused: readonly string[] = []
): StoredChat[] {
  const theirs = new Map<string, number>()
  for (const raw of remote) {
    const c = parseConversation(raw)
    if (c !== null) {
      theirs.set(c.id, c.updatedAt)
    }
  }
  return local.chats.filter((c) => {
    const at = theirs.get(c.id)
    return at === undefined || c.updatedAt > at || refused.includes(c.id)
  })
}

/** Chats deleted in this browser: kept so a sync never brings them back. */
export const DELETED_KEY = 'offgrid.chat-deleted.v1'
const DELETED_CAP = 1000

export interface DeletedChats {
  /** Never shown again here, whatever the desktop's list holds. */
  readonly hidden: readonly string[]
  /** Still to delete on the desktop: deleted while it was not reachable. */
  readonly pending: readonly string[]
}

const ids = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []

export function parseDeleted(raw: unknown): DeletedChats {
  const r = (raw ?? {}) as { hidden?: unknown; pending?: unknown }
  return { hidden: ids(r.hidden), pending: ids(r.pending) }
}

/** Remember deleted chats; `onDesktop` also queues them to delete from the desktop. */
export function rememberDeleted(
  d: DeletedChats,
  deleted: readonly string[],
  onDesktop: boolean
): DeletedChats {
  const add = (list: readonly string[]): string[] =>
    [...deleted, ...list.filter((id) => !deleted.includes(id))].slice(0, DELETED_CAP)
  return { hidden: add(d.hidden), pending: onDesktop ? add(d.pending) : [...d.pending] }
}

/** The desktop confirmed these deletes. */
export function deletedOnDesktop(d: DeletedChats, done: readonly string[]): DeletedChats {
  return { hidden: [...d.hidden], pending: d.pending.filter((id) => !done.includes(id)) }
}

/** The desktop's list without the chats deleted here. */
export function withoutDeleted<T extends { readonly id?: unknown }>(
  remote: readonly T[],
  d: DeletedChats
): T[] {
  return remote.filter((c) => !(typeof c.id === 'string' && d.hidden.includes(c.id)))
}

/**
 * Chats whose local edit the desktop refused (an Edit or Regenerate that rewrote turns the
 * desktop has moved on from). The rule: the local copy stays and is sent at every sync, and no
 * desktop copy replaces it, however new, until the desktop takes it. Never lost in silence.
 */
export const REFUSED_KEY = 'offgrid.chat-refused.v1'

export function parseRefused(raw: unknown): string[] {
  return ids(raw).slice(0, DELETED_CAP)
}

/** After a send: refused keeps the chat marked, taken clears it. */
export function markRefused(refused: readonly string[], id: string, isRefused: boolean): string[] {
  const rest = refused.filter((r) => r !== id)
  return isRefused ? [id, ...rest].slice(0, DELETED_CAP) : rest
}

/**
 * One sync, decided against the deletions and refused edits known now. A chat deleted while the
 * desktop's list was on its way stays deleted: it is left out of the local library, out of what
 * came back, and out of what is sent back. A refused edit stays local and is sent again.
 */
export function planSync(
  local: ChatLibrary,
  remote: readonly DesktopConversation[],
  marks: { readonly deleted: DeletedChats; readonly refused?: readonly string[] }
): MergeResult & { readonly push: StoredChat[] } {
  const { deleted, refused = [] } = marks
  const kept: ChatLibrary = { ...local, chats: withoutDeleted(local.chats, deleted) }
  const theirs = withoutDeleted(remote, deleted)
  return {
    ...mergeLibrary(kept, theirs, refused),
    push: chatsToPush(kept, theirs, refused)
  }
}
