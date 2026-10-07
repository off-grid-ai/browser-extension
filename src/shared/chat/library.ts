// The chat library — every saved conversation, the pure half.
//
// v1 stored exactly one conversation, so "New chat" destroyed the previous one. A chat
// surface people return to needs the opposite: every conversation kept, listed newest first,
// reopenable, deletable. This module owns the rules (titles, ordering, caps, validation,
// search); src/sidepanel/library-store.ts is the browser.storage shell around it.
//
// Still extension-local. The gateway has no conversation endpoints (docs/GATEWAY_CHATS.md);
// when the desktop grows them, this shape is what gets synced.

import { fromPersisted, MAX_STORED_CHARS, MAX_STORED_TURNS, type PersistedTurn } from './persisted'

export const LIBRARY_KEY = 'offgrid.library.v2'

export interface StoredChat {
  readonly id: string
  readonly title: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly turns: readonly PersistedTurn[]
}

export interface ChatLibrary {
  readonly version: 2
  readonly chats: readonly StoredChat[]
}

export const EMPTY_LIBRARY: ChatLibrary = { version: 2, chats: [] }

/** Most chats kept. The oldest fall off, like any chat app's retention window. */
export const MAX_CHATS = 100

/**
 * Total characters kept across every chat.
 *
 * storage.local is 10 MB without `unlimitedStorage`, and asking for that permission to hold
 * chat logs is not worth the privilege. 3M chars stays well under the quota once JSON
 * overhead is counted.
 */
export const MAX_LIBRARY_CHARS = 3_000_000

const TITLE_CHARS = 48

/** A title from the first question, the way every chat app names a conversation. */
export function deriveTitle(turns: readonly PersistedTurn[]): string {
  const first = turns.find((t) => t.role === 'user')?.content ?? ''
  const line = first.replace(/\s+/g, ' ').trim()
  if (!line) {
    return 'New chat'
  }
  return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 3).trimEnd()}...` : line
}

function trimTurns(turns: readonly PersistedTurn[]): PersistedTurn[] {
  return turns
    .slice(-MAX_STORED_TURNS)
    .map((t) =>
      t.content.length > MAX_STORED_CHARS
        ? { ...t, content: t.content.slice(0, MAX_STORED_CHARS) }
        : t
    )
}

function chatChars(chat: StoredChat): number {
  return chat.turns.reduce(
    (n, t) => n + t.content.length + (t.image?.length ?? 0) + (t.reasoning?.length ?? 0),
    0
  )
}

/** Drop the oldest chats until the library fits both caps. Input must be newest first. */
function enforceCaps(chats: readonly StoredChat[]): StoredChat[] {
  const out: StoredChat[] = []
  let total = 0
  for (const chat of chats.slice(0, MAX_CHATS)) {
    total += chatChars(chat)
    // Always keep the newest chat, even alone over budget: it is the one being written.
    if (out.length > 0 && total > MAX_LIBRARY_CHARS) {
      break
    }
    out.push(chat)
  }
  return out
}

/**
 * Save a conversation into the library.
 *
 * The title is fixed on first save and not re-derived, so a chat does not rename itself
 * under the user as it grows.
 */
export function upsertChat(
  library: ChatLibrary,
  chat: { id: string; turns: readonly PersistedTurn[] },
  now: number
): ChatLibrary {
  const existing = library.chats.find((c) => c.id === chat.id)
  const turns = trimTurns(chat.turns)
  const saved: StoredChat = {
    id: chat.id,
    title: existing?.title ?? deriveTitle(turns),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    turns
  }
  const rest = library.chats.filter((c) => c.id !== chat.id)
  return { version: 2, chats: enforceCaps([saved, ...rest]) }
}

export function deleteChat(library: ChatLibrary, id: string): ChatLibrary {
  return { version: 2, chats: library.chats.filter((c) => c.id !== id) }
}

/**
 * A new title is an edit like any other: it moves `updatedAt` on, so a sync sends it and it wins
 * over a desktop copy from before it. The chat moves to the front, keeping the library newest first.
 */
export function renameChat(
  library: ChatLibrary,
  { id, title }: { id: string; title: string },
  now: number
): ChatLibrary {
  const clean = title.replace(/\s+/g, ' ').trim()
  const chat = library.chats.find((c) => c.id === id)
  if (!clean || !chat) {
    return library
  }
  const rest = library.chats.filter((c) => c.id !== id)
  return { version: 2, chats: [{ ...chat, title: clean, updatedAt: now }, ...rest] }
}

function parseChat(raw: unknown): StoredChat | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const c = raw as Record<string, unknown>
  if (typeof c.id !== 'string' || !c.id || typeof c.title !== 'string') {
    return null
  }
  if (typeof c.createdAt !== 'number' || typeof c.updatedAt !== 'number') {
    return null
  }
  // Reuse the v1 turn validator by wrapping: one rule for what a stored turn is.
  const turns = fromPersisted({ version: 1, turns: c.turns })
  if (!turns) {
    return null
  }
  return { id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt, turns }
}

/**
 * Validate whatever came out of storage.
 *
 * A malformed chat is dropped on its own; it does not take the rest of the library with it.
 * Storage is untrusted for the same reason as in persisted.ts — these turns are replayed into
 * model requests.
 */
export function parseLibrary(raw: unknown): ChatLibrary {
  if (typeof raw !== 'object' || raw === null) {
    return EMPTY_LIBRARY
  }
  const value = raw as { version?: unknown; chats?: unknown }
  if (value.version !== 2 || !Array.isArray(value.chats)) {
    return EMPTY_LIBRARY
  }
  const chats = value.chats
    .map(parseChat)
    .filter((c): c is StoredChat => c !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt)
  return { version: 2, chats }
}

/**
 * Carry a v1 single conversation into the library, so upgrading does not lose it.
 * Returns the library unchanged when there is nothing to migrate.
 */
export function migrateV1(library: ChatLibrary, rawV1: unknown, id: string): ChatLibrary {
  const turns = fromPersisted(rawV1)
  if (!turns || turns.length === 0) {
    return library
  }
  const updatedAt = (rawV1 as { updatedAt?: unknown }).updatedAt
  return upsertChat(library, { id, turns }, typeof updatedAt === 'number' ? updatedAt : 0)
}

export type RecencyGroup = 'Today' | 'Yesterday' | 'Previous 7 days' | 'Previous 30 days' | 'Older'

const DAY = 86_400_000

function startOfDay(t: number): number {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function recencyGroup(updatedAt: number, now: number): RecencyGroup {
  const today = startOfDay(now)
  if (updatedAt >= today) {
    return 'Today'
  }
  if (updatedAt >= today - DAY) {
    return 'Yesterday'
  }
  if (updatedAt >= today - 7 * DAY) {
    return 'Previous 7 days'
  }
  return updatedAt >= today - 30 * DAY ? 'Previous 30 days' : 'Older'
}

/** Chats bucketed the way ChatGPT's sidebar lists them. Empty groups are omitted. */
export function groupByRecency(
  chats: readonly StoredChat[],
  now: number
): { group: RecencyGroup; chats: StoredChat[] }[] {
  const out: { group: RecencyGroup; chats: StoredChat[] }[] = []
  for (const chat of chats) {
    const group = recencyGroup(chat.updatedAt, now)
    const last = out.at(-1)
    if (last?.group === group) {
      last.chats.push(chat)
    } else {
      out.push({ group, chats: [chat] })
    }
  }
  return out
}

export interface ChatMatch {
  readonly id: string
  readonly title: string
  readonly updatedAt: number
  readonly snippet: string
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1)
}

const SNIPPET_CHARS = 240

function snippetAround(content: string, words: readonly string[]): string {
  const lower = content.toLowerCase()
  const at = words.map((w) => lower.indexOf(w)).find((i) => i >= 0) ?? 0
  const start = Math.max(0, at - 60)
  const text = content
    .slice(start, start + SNIPPET_CHARS)
    .replace(/\s+/g, ' ')
    .trim()
  return start > 0 ? `...${text}` : text
}

/**
 * Keyword search across saved chats.
 *
 * Powers both the history filter and the model's `search_chats` tool. Scored by how many
 * distinct query words a chat contains (title hits count double), newest first on ties.
 * Deliberately simple: no embeddings call, so it works with only a chat model loaded.
 */
export function searchChats(
  library: ChatLibrary,
  query: string,
  options: { limit?: number; excludeId?: string } = {}
): ChatMatch[] {
  const words = [...new Set(tokenize(query))]
  if (words.length === 0) {
    return []
  }
  const scored: { chat: StoredChat; score: number; best: string }[] = []
  for (const chat of library.chats) {
    if (chat.id === options.excludeId) {
      continue
    }
    const title = chat.title.toLowerCase()
    let best = ''
    let bestHits = 0
    let score = 0
    for (const w of words) {
      if (title.includes(w)) {
        score += 2
      }
    }
    for (const turn of chat.turns) {
      const lower = turn.content.toLowerCase()
      const hits = words.filter((w) => lower.includes(w)).length
      if (hits > bestHits) {
        bestHits = hits
        best = turn.content
      }
    }
    score += bestHits
    if (score > 0) {
      scored.push({ chat, score, best })
    }
  }
  return scored
    .sort((a, b) => b.score - a.score || b.chat.updatedAt - a.chat.updatedAt)
    .slice(0, options.limit ?? 5)
    .map(({ chat, best }) => ({
      id: chat.id,
      title: chat.title,
      updatedAt: chat.updatedAt,
      snippet: snippetAround(best || chat.title, words)
    }))
}
