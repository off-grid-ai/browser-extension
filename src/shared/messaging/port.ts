// The streaming chat protocol, carried over a long-lived runtime port.
//
// `runtime.sendMessage` is request/response — it cannot deliver tokens as they arrive, so
// chat uses `runtime.connect` instead. The port also gives cancellation for free: the
// worker learns the panel closed via onDisconnect and aborts the in-flight generation,
// rather than streaming into a surface nobody is watching.
//
// Pure: frame shapes and their validators, no extension APIs. Every inbound frame is
// validated for the same reason as contracts.ts — the channel is shared, and a worker that
// switches on an unvalidated `type` is a liability.

import { MESSAGE_SOURCE } from './contracts'

/** Port name the panel connects with. The worker rejects any other name. */
export const CHAT_PORT = 'offgrid-chat'

/** What the UI asks the worker to do. */
export type ChatCommand =
  | {
      readonly type: 'start'
      readonly prompt: string
      readonly model: string
      /** Extracted text of the current tab, when the user enabled page context. */
      readonly pageText?: string
      /** A screenshot data URI, when the user attached one. */
      readonly imageDataUrl?: string
    }
  | { readonly type: 'cancel' }

/** What the worker streams back. */
export type ChatEvent =
  | { readonly type: 'delta'; readonly content: string; readonly reasoning: string }
  | { readonly type: 'done' }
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
}

export function portFrame<T>(frame: T): PortFrame<T> {
  return { source: MESSAGE_SOURCE, frame }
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

  if (frame.type === 'cancel') {
    return { type: 'cancel' }
  }

  if (frame.type !== 'start') {
    return null
  }

  // A start with an empty prompt is not a degenerate request to handle gracefully; it is a
  // malformed frame. Rejecting it here keeps the worker from spending a generation on it.
  if (!isNonEmptyString(frame.prompt) || !isNonEmptyString(frame.model)) {
    return null
  }

  if (frame.pageText !== undefined && typeof frame.pageText !== 'string') {
    return null
  }

  if (frame.imageDataUrl !== undefined) {
    // Validated against a strict allowlist rather than a `startsWith('data:image')` check.
    // The value reaches an HTTP body; a permissive check here would let an arbitrary
    // string (or an svg+xml payload) through.
    if (typeof frame.imageDataUrl !== 'string' || !IMAGE_DATA_URL.test(frame.imageDataUrl)) {
      return null
    }
  }

  return {
    type: 'start',
    prompt: frame.prompt,
    model: frame.model,
    ...(frame.pageText === undefined ? {} : { pageText: frame.pageText }),
    ...(frame.imageDataUrl === undefined ? {} : { imageDataUrl: frame.imageDataUrl })
  }
}

export function parseEvent(raw: unknown): ChatEvent | null {
  const frame = unwrap(raw)
  if (!frame) {
    return null
  }

  switch (frame.type) {
    case 'delta':
      if (typeof frame.content !== 'string' || typeof frame.reasoning !== 'string') {
        return null
      }
      return { type: 'delta', content: frame.content, reasoning: frame.reasoning }
    case 'done':
      return { type: 'done' }
    case 'error':
      if (!isNonEmptyString(frame.kind) || !isNonEmptyString(frame.message)) {
        return null
      }
      return { type: 'error', kind: frame.kind, message: frame.message }
    case 'accepted':
      return {
        type: 'accepted',
        usedPageText: frame.usedPageText === true,
        usedImage: frame.usedImage === true
      }
    default:
      return null
  }
}
