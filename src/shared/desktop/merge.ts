// Desktop owns stored transcripts. The browser keeps a bounded display cache.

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

/** Where Desktop's window of latest turns starts in its stored transcript. */
function windowStart(turns: readonly unknown[], turnCount: unknown): number {
  return Number.isSafeInteger(turnCount) && Number(turnCount) >= turns.length
    ? Number(turnCount) - turns.length
    : 0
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
  const value = raw as { turns?: unknown; turnCount?: unknown }
  const indexed = Array.isArray(value.turns)
    ? value.turns.map((turn, i) => {
        const { id, versions, ...rest } = turn as { id?: unknown; versions?: unknown }
        return {
          desktopTurnIndex: windowStart(value.turns as unknown[], value.turnCount) + i,
          ...(id === undefined ? {} : { desktopId: id }),
          ...(versions === undefined ? {} : { desktopVersions: versions }),
          ...rest
        }
      })
    : value.turns
  const chat = parseLibrary({ version: 2, chats: [{ ...raw, turns: indexed }] }).chats[0]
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
  // Desktop sends a window of its latest turns, so a turn is found by its Desktop index.
  // A cached turn without an index can only be matched by position.
  const byIndex = new Map(
    mine.flatMap((t) =>
      t.desktopTurnIndex === undefined ? [] : [[t.desktopTurnIndex, t] as const]
    )
  )
  return theirs.map((t, i) => {
    const own =
      (t.desktopTurnIndex === undefined ? undefined : byIndex.get(t.desktopTurnIndex)) ??
      (mine[i]?.desktopTurnIndex === undefined ? mine[i] : undefined)
    return own && own.role === t.role && own.content === t.content ? { ...own, ...t } : t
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
 * Desktop content always wins for a known ID. Browser-only display details can survive.
 */
export function mergeLibrary(
  local: ChatLibrary,
  remote: readonly DesktopConversation[]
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
    byId.set(c.id, toStoredChat(c, mine))
  }
  const chats = capChats([...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt))
  const origins: Record<string, ConversationOrigin> = {}
  for (const c of chats) {
    origins[c.id] = remoteOrigin.get(c.id) ?? 'browser'
  }
  return { library: { version: 2, chats }, origins }
}
