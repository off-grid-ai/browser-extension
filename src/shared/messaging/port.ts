// The streaming chat protocol, carried over a long-lived runtime port.
//
// The runtime port carries events. Disconnect detaches; only explicit Stop sends cancel.
//
// Pure: frame shapes and their validators, no extension APIs. Every inbound frame is
// validated for the same reason as contracts.ts — the channel is shared, and a worker that
// switches on an unvalidated `type` is a liability.

import { parseTaskCommand, TASK_EVENT_PARSERS, type TaskCommand, type TaskEvent } from './port-task'
import { eventErrorCopy } from '../desktop/desktop-errors'
import { cleanSuggestion } from '../agent/next-action'
import type { GenerationMetrics } from '../chat/generation-metrics'
import { MAX_BRANCH_FROM } from '../bridge/chat'
import { doneEvent } from './port-metrics'
import { MESSAGE_SOURCE } from './contracts'

/** Port name the panel connects with. The worker rejects any other name. */
export const CHAT_PORT = 'offgrid-chat'

/** One prior turn, replayed by the UI so the worker does not have to remember it. */
export interface HistoryTurn {
  readonly role: 'user' | 'assistant'
  readonly content: string
}

/** What the UI asks the worker to do. */
export type ChatCommand =
  | {
      readonly type: 'start'
      readonly branch?: boolean
      readonly branchFrom?: number
      readonly conversationId?: string
      readonly runId?: string
      readonly prompt: string
      readonly model: string
      /** Initial history for a new Desktop conversation only. */
      readonly history?: readonly HistoryTurn[]
      /** Extracted text of the current tab, when the user enabled page context. */
      readonly pageText?: string
      /** A screenshot data URI, when the user attached one. */
      readonly imageDataUrl?: string
      /** 'image' generates a picture from the prompt instead of a chat reply. */
      readonly mode?: ChatMode
      /** The tab this chat belongs to: an agent run drives that tab, not whichever is active. */
      readonly tabId?: number
    }
  | { readonly type: 'resume'; readonly conversationId: string }
  | { readonly type: 'cancel' }
  | TaskCommand

/** chat: a reply. image: generate a picture. agent: operate the current tab with tools. */
export type ChatMode = 'chat' | 'image' | 'agent'

/** What the worker streams back. */
export type ChatEvent =
  | { readonly type: 'identity'; readonly conversationId: string; readonly promptIndex?: number }
  | {
      readonly type: 'resume'
      readonly promptIndex?: number
      readonly conversationId: string
      readonly prompt: string
      readonly history: readonly HistoryTurn[]
    }
  | { readonly type: 'delta'; readonly content: string; readonly reasoning: string }
  | { readonly type: 'done'; readonly metrics?: GenerationMetrics }
  /** An agent step started or finished (mode 'agent'); same id updates the same step. */
  | {
      readonly type: 'step'
      readonly id: string
      readonly label: string
      readonly status: 'running' | 'done' | 'failed'
      readonly summary?: string
      readonly ms?: number
    }
  /** A generated image for the open turn (mode 'image'). JPEG or PNG data URI. */
  | { readonly type: 'image'; readonly dataUrl: string }
  /** The desktop's web task for this turn, as it stands (shared/agent/task-view.ts). */
  | TaskEvent
  /** After an Agent run: a next step to offer as the composer's placeholder (Tab takes it). */
  | { readonly type: 'suggest'; readonly text: string }
  | { readonly type: 'error'; readonly kind: string; readonly message: string }
  /** Emitted once before the first delta, so the UI can show what was actually sent. */
  | {
      readonly type: 'accepted'
      readonly usedPageText: boolean
      readonly usedImage: boolean
    }

export interface PortFrame<T> {
  readonly source: typeof MESSAGE_SOURCE
  readonly frame: T
  readonly runId?: string
}

export function portFrame<T>(frame: T, runId?: string): PortFrame<T> {
  return { source: MESSAGE_SOURCE, frame, ...(runId === undefined ? {} : { runId }) }
}

/** Unwrap and source-check a port frame. Returns null for anything foreign. */
function unwrap(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; frame?: unknown }
  if (env.source !== MESSAGE_SOURCE) {
    return null
  }
  if (typeof env.frame !== 'object' || env.frame === null) {
    return null
  }
  return env.frame as Record<string, unknown>
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0
}

/** Data URIs we will forward to the model. PNG and JPEG only — see screenshot/encode.ts. */
const IMAGE_DATA_URL = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/

export function parseCommand(raw: unknown): ChatCommand | null {
  const frame = unwrap(raw)
  if (!frame) {
    return null
  }
  if (frame.type === 'resume' && typeof frame.conversationId === 'string') {
    return { type: 'resume', conversationId: frame.conversationId }
  }
  if (frame.type === 'cancel') {
    return { type: 'cancel' }
  }
  if (frame.type === 'control' || frame.type === 'guide') {
    return parseTaskCommand(frame)
  }
  if (frame.type !== 'start') {
    return null
  }
  return parseStart(frame)
}

/** Validate a start frame, including initial history. */
function parseStart(frame: Record<string, unknown>): ChatCommand | null {
  // Reject an empty prompt before the worker starts a generation.
  if (!isNonEmptyString(frame.prompt) || !isNonEmptyString(frame.model)) {
    return null
  }

  if (!optionalFieldsValid(frame)) {
    return null
  }

  let history: HistoryTurn[] | undefined
  if (frame.history !== undefined) {
    const parsed = parseHistory(frame.history)
    if (parsed === null) {
      return null
    }
    history = parsed
  }

  return {
    type: 'start',
    ...(typeof frame.conversationId === 'string' ? { conversationId: frame.conversationId } : {}),
    ...(typeof frame.runId === 'string' ? { runId: frame.runId } : {}),
    prompt: frame.prompt,
    ...(frame.branch === true ? { branch: true } : {}),
    ...branchField(frame),
    model: frame.model,
    ...(history === undefined ? {} : { history }),
    ...(frame.pageText === undefined ? {} : { pageText: frame.pageText as string }),
    ...(frame.imageDataUrl === undefined ? {} : { imageDataUrl: frame.imageDataUrl as string }),
    ...(frame.mode === 'image' || frame.mode === 'agent' ? { mode: frame.mode } : {}),
    ...(frame.tabId === undefined ? {} : { tabId: frame.tabId as number })
  }
}

const MODES = new Set(['chat', 'image', 'agent'])

/** The scalar optional fields of a start frame: page text, attached image, mode, tab. */
function optionalFieldsValid(frame: Record<string, unknown>): boolean {
  if (
    frame.branchFrom !== undefined &&
    (!Number.isSafeInteger(frame.branchFrom) ||
      Number(frame.branchFrom) < 0 ||
      Number(frame.branchFrom) > MAX_BRANCH_FROM)
  ) {
    return false
  }
  if (frame.pageText !== undefined && typeof frame.pageText !== 'string') {
    return false
  }
  // Validated against a strict allowlist rather than a `startsWith('data:image')` check.
  // The value reaches an HTTP body; a permissive check would let an arbitrary string (or an
  // svg+xml payload) through.
  if (
    frame.imageDataUrl !== undefined &&
    (typeof frame.imageDataUrl !== 'string' || !IMAGE_DATA_URL.test(frame.imageDataUrl))
  ) {
    return false
  }
  if (
    frame.tabId !== undefined &&
    !(Number.isSafeInteger(frame.tabId) && Number(frame.tabId) >= 0)
  ) {
    return false
  }
  return frame.mode === undefined || MODES.has(frame.mode as string)
}

/**
 * Validate a replayed transcript.
 *
 * Rebuilt turn by turn rather than cast: this array goes straight into a model request, and
 * an unvalidated role would let a caller inject a `system` turn that overrides our own
 * instructions. Only 'user' and 'assistant' are accepted.
 */
function parseHistory(raw: unknown): HistoryTurn[] | null {
  if (!Array.isArray(raw)) {
    return null
  }
  const out: HistoryTurn[] = []
  for (const item of raw) {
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

type EventParser = (frame: Record<string, unknown>) => ChatEvent | null

/** One validator per event type; each rebuilds the event it accepts. */
const EVENT_PARSERS: Record<string, EventParser> = {
  ...TASK_EVENT_PARSERS,
  identity: (f) =>
    typeof f.conversationId === 'string'
      ? {
          type: 'identity',
          conversationId: f.conversationId,
          ...(Number.isSafeInteger(f.promptIndex) && Number(f.promptIndex) >= 0
            ? { promptIndex: Number(f.promptIndex) }
            : {})
        }
      : null,
  resume: (f) => {
    const history = parseHistory(f.history)
    return typeof f.conversationId === 'string' && typeof f.prompt === 'string' && history
      ? {
          type: 'resume',
          conversationId: f.conversationId,
          prompt: f.prompt,
          history,
          ...(Number.isSafeInteger(f.promptIndex) && Number(f.promptIndex) >= history.length
            ? { promptIndex: Number(f.promptIndex) }
            : {})
        }
      : null
  },
  delta: (f) =>
    typeof f.content === 'string' && typeof f.reasoning === 'string'
      ? { type: 'delta', content: f.content, reasoning: f.reasoning }
      : null,
  done: (f) => doneEvent(f.metrics),
  step: (f) => parseStep(f),
  suggest: (f) => {
    const text = typeof f.text === 'string' ? cleanSuggestion(f.text) : null
    return text ? { type: 'suggest', text } : null
  },
  image: (f) =>
    typeof f.dataUrl === 'string' && IMAGE_DATA_URL.test(f.dataUrl)
      ? { type: 'image', dataUrl: f.dataUrl }
      : null,
  error: (f) =>
    isNonEmptyString(f.kind) && typeof f.message === 'string'
      ? { type: 'error', kind: f.kind, message: eventErrorCopy(f.message, f.kind) }
      : null,
  accepted: (f) => ({
    type: 'accepted',
    usedPageText: f.usedPageText === true,
    usedImage: f.usedImage === true
  })
}

export function parseEvent(raw: unknown): ChatEvent | null {
  const envelope = parseRunEvent(raw)
  return envelope?.event ?? null
}

export function parseRunEvent(raw: unknown): { runId: string; event: ChatEvent } | null {
  const frame = unwrap(raw)
  const runId = (raw as { runId?: unknown } | null)?.runId
  if (!frame || !isNonEmptyString(runId) || !runId.trim()) {
    return null
  }
  const event = parseDesktopEvent(frame)
  return event ? { runId, event } : null
}

/** Desktop event pages have no port envelope; the observer supplies their run ID. */
export function parseDesktopEvent(raw: unknown): ChatEvent | null {
  const frame =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null
  // Own keys only: a frame typed "constructor" or "toString" must not reach an inherited function.
  const parse =
    frame && typeof frame.type === 'string' && Object.hasOwn(EVENT_PARSERS, frame.type)
      ? EVENT_PARSERS[frame.type]
      : undefined
  return frame && parse ? parse(frame) : null
}

const STEP_STATUS = new Set(['running', 'done', 'failed'])

function parseStep(frame: Record<string, unknown>): ChatEvent | null {
  if (!isNonEmptyString(frame.id) || !isNonEmptyString(frame.label)) {
    return null
  }
  if (typeof frame.status !== 'string' || !STEP_STATUS.has(frame.status)) {
    return null
  }
  const ms = frame.ms
  return {
    type: 'step',
    id: frame.id,
    label: frame.label.slice(0, 200),
    status: frame.status as 'running' | 'done' | 'failed',
    ...(isNonEmptyString(frame.summary) ? { summary: frame.summary.slice(0, 200) } : {}),
    ...(typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? { ms } : {})
  }
}

function branchField(frame: Record<string, unknown>): { branchFrom?: number } {
  return frame.branchFrom === undefined ? {} : { branchFrom: Number(frame.branchFrom) }
}
