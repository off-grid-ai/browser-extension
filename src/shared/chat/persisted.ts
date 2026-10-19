// Stored turn rules, shared by the v1 migration and the v2 library (library.ts).
//
// The panel is a long-lived surface, but not an immortal one: closing it destroys the React
// tree and the transcript with it. Persisting means reopening the panel resumes where you
// were, which is what "chats in the browser" means locally.
//
// This does NOT sync to the desktop app's chat list. The gateway exposes no conversation
// endpoints at all (see docs/GATEWAY_CHATS.md) — chats live in the desktop's SQLite behind
// Electron IPC. Local persistence is the honest half of the feature; the other half is a
// desktop work item, not something the extension can reach.

/**
 * The v1 single-conversation key. Read once by the library store to migrate an existing
 * conversation into the v2 library (shared/chat/library.ts), then removed.
 */
import type { GenerationMetrics } from '../chat/generation-metrics'
import { parseTaskView, type TaskView } from '../agent/task-view'

export const CONVERSATION_KEY = 'offgrid.conversation.v1'

export interface PersistedTurn {
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly desktopTurnIndex?: number
  /** Desktop's id for this turn, so a version of it can be chosen there. */
  readonly desktopId?: string
  /** Where this turn sits among its versions on Desktop (a retried answer, an edited question). */
  readonly desktopVersions?: { readonly index: number; readonly count: number }
  /** A generated image on an assistant turn. Kept for display, never sent to the model. */
  readonly image?: string
  // Display only, never sent to the model: so a reopened chat looks as it did, as the
  // desktop keeps reasoning, tool rows and timing across a reload.
  readonly reasoning?: string
  readonly steps?: readonly StoredStep[]
  readonly createdAt?: number
  readonly generationMs?: number
  readonly metrics?: GenerationMetrics
  readonly context?: { readonly page: boolean; readonly image: boolean }
  /** The user stopped this turn; what arrived is kept. */
  readonly stopped?: boolean
  /** The desktop's web task this turn handed over, without its step screens. */
  readonly task?: TaskView
}

export interface StoredStep {
  readonly id: string
  readonly label: string
  readonly status: 'running' | 'done' | 'failed'
  readonly summary?: string
  readonly ms?: number
}

/** Steps kept per turn; a long agent run keeps its first ones. */
export const MAX_STORED_STEPS = 30
/** A step's label or summary, at most. */
const MAX_STEP_TEXT = 300

/** Stored images: JPEG or PNG data URIs only, the same allowlist the port uses. */
const STORED_IMAGE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/

/** Largest stored image. The worker re-encodes generated images well under this. */
export const MAX_STORED_IMAGE_CHARS = 1_500_000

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
    const turn = item as { role?: unknown; content?: unknown; image?: unknown }
    if (turn.role !== 'user' && turn.role !== 'assistant') {
      return null
    }
    if (typeof turn.content !== 'string') {
      return null
    }
    out.push({
      role: turn.role,
      content: turn.content,
      ...storedImage(turn.image),
      ...storedDetails(item as Record<string, unknown>)
    })
  }
  return out
}

/** Keep a stored image only if it is a valid, bounded data URI; drop it otherwise. */
function storedImage(raw: unknown): { image?: string } {
  return typeof raw === 'string' && raw.length <= MAX_STORED_IMAGE_CHARS && STORED_IMAGE.test(raw)
    ? { image: raw }
    : {}
}

const count = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const text = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v ? v.slice(0, max) : undefined

function storedStep(raw: unknown): StoredStep | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const s = raw as Record<string, unknown>
  const id = text(s.id, 100)
  const label = text(s.label, MAX_STEP_TEXT)
  if (!id || !label || (s.status !== 'running' && s.status !== 'done' && s.status !== 'failed')) {
    return null
  }
  const summary = text(s.summary, MAX_STEP_TEXT)
  return {
    id,
    label,
    status: s.status,
    ...(summary ? { summary } : {}),
    ...(count(s.ms) ? { ms: s.ms } : {})
  }
}

function storedMetrics(raw: unknown): { metrics?: GenerationMetrics } {
  if (typeof raw !== 'object' || raw === null) {
    return {}
  }
  const m = raw as Record<string, unknown>
  const model = text(m.model, 300)
  const metrics: GenerationMetrics = {
    ...(model ? { model } : {}),
    ...(count(m.promptTokens) ? { promptTokens: m.promptTokens } : {}),
    ...(count(m.completionTokens) ? { completionTokens: m.completionTokens } : {}),
    ...(count(m.tokensPerSecond) ? { tokensPerSecond: m.tokensPerSecond } : {})
  }
  return Object.keys(metrics).length ? { metrics } : {}
}

function storedTask(raw: unknown): { task?: TaskView } {
  const task = raw === undefined ? null : parseTaskView(raw)
  return task ? { task } : {}
}

/** The display details of a stored turn, each kept only when valid and bounded. */
function storedDetails(t: Record<string, unknown>): Partial<PersistedTurn> {
  const reasoning = text(t.reasoning, MAX_STORED_CHARS)
  const steps = Array.isArray(t.steps)
    ? t.steps
        .map(storedStep)
        .filter((s): s is StoredStep => s !== null)
        .slice(0, MAX_STORED_STEPS)
    : []
  const c = t.context as { page?: unknown; image?: unknown } | null | undefined
  const context =
    c && typeof c.page === 'boolean' && typeof c.image === 'boolean'
      ? { page: c.page, image: c.image }
      : undefined
  return {
    ...(reasoning ? { reasoning } : {}),
    ...(steps.length ? { steps } : {}),
    ...(count(t.createdAt) && t.createdAt > 0 ? { createdAt: t.createdAt } : {}),
    ...(count(t.generationMs) ? { generationMs: t.generationMs } : {}),
    ...storedMetrics(t.metrics),
    ...(context ? { context } : {}),
    ...(t.stopped === true ? { stopped: true } : {}),
    ...(Number.isSafeInteger(t.desktopTurnIndex) && Number(t.desktopTurnIndex) >= 0
      ? { desktopTurnIndex: Number(t.desktopTurnIndex) }
      : {}),
    ...storedDesktopPlace(t),
    ...storedTask(t.task)
  }
}

/** Desktop's id for a turn, and its place among its versions there when it has others. */
function storedDesktopPlace(t: {
  desktopId?: unknown
  desktopVersions?: unknown
}): Pick<PersistedTurn, 'desktopId' | 'desktopVersions'> {
  return {
    ...(typeof t.desktopId === 'string' && /^[\w:-]{1,128}$/.test(t.desktopId)
      ? { desktopId: t.desktopId }
      : {}),
    ...storedVersions(t.desktopVersions)
  }
}

function storedVersions(value: unknown): Pick<PersistedTurn, 'desktopVersions'> {
  const v = value as { index?: unknown; count?: unknown } | null | undefined
  return v &&
    Number.isSafeInteger(v.index) &&
    Number.isSafeInteger(v.count) &&
    Number(v.index) >= 0 &&
    Number(v.count) > 1 &&
    Number(v.index) < Number(v.count)
    ? { desktopVersions: { index: Number(v.index), count: Number(v.count) } }
    : {}
}
