// Conversation persistence — the pure half.
//
// The panel is a long-lived surface, but not an immortal one: closing it destroys the React
// tree and the transcript with it. Persisting means reopening the panel resumes where you
// were, which is what "chats in the browser" means locally.
//
// This does NOT sync to the desktop app's chat list. The gateway exposes no conversation
// endpoints at all (see docs/GATEWAY_CHATS.md) — chats live in the desktop's SQLite behind
// Electron IPC. Local persistence is the honest half of the feature; the other half is a
// desktop work item, not something the extension can reach.

/** Storage key. Versioned so a shape change can be detected rather than mis-parsed. */
export const CONVERSATION_KEY = 'offgrid.conversation.v1'

export interface PersistedTurn {
  readonly role: 'user' | 'assistant'
  readonly content: string
}

export interface PersistedConversation {
  readonly version: 1
  readonly updatedAt: number
  readonly turns: readonly PersistedTurn[]
}

/**
 * Cap on stored turns.
 *
 * Extension storage is not a database, and a panel left open for weeks would otherwise grow
 * without limit. 40 turns is far more than the model ever sees (history is bounded to 10 in
 * prompt.ts) while still letting a user scroll back through a real session.
 */
export const MAX_STORED_TURNS = 40

/** Cap on a single stored turn, so one pasted document cannot blow the storage quota. */
export const MAX_STORED_CHARS = 20_000

export function toPersisted(turns: readonly PersistedTurn[], now: number): PersistedConversation {
  const trimmed = turns.slice(-MAX_STORED_TURNS).map((t) => ({
    role: t.role,
    content: t.content.length > MAX_STORED_CHARS ? t.content.slice(0, MAX_STORED_CHARS) : t.content
  }))
  return { version: 1, updatedAt: now, turns: trimmed }
}

/**
 * Validate whatever came out of storage.
 *
 * Returns null rather than throwing, and rebuilds turn by turn rather than casting. Storage
 * is not a trusted source: another extension version, a corrupted write, or a hand-edited
 * value all land here, and this array is replayed into a model request.
 */
export function fromPersisted(raw: unknown): PersistedTurn[] | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const value = raw as { version?: unknown; turns?: unknown }
  if (value.version !== 1) {
    // A newer or unrecognized version is discarded, not guessed at. Losing a transcript is
    // better than replaying a half-understood one.
    return null
  }
  if (!Array.isArray(value.turns)) {
    return null
  }

  const out: PersistedTurn[] = []
  for (const item of value.turns) {
    if (typeof item !== 'object' || item === null) {
      return null
    }
    const turn = item as { role?: unknown; content?: unknown }
    if (turn.role !== 'user' && turn.role !== 'assistant') {
      return null
    }
    if (typeof turn.content !== 'string') {
      return null
    }
    out.push({ role: turn.role, content: turn.content })
  }
  return out
}
