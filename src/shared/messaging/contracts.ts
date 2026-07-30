// The typed runtime-message contract between the three MV3 contexts.
//
// This exists because `runtime.sendMessage` is untyped `any` on both ends, and the content
// script's messages arrive from a context the host page can influence. Every inbound
// message is validated here before the worker acts on it — an unvalidated switch on
// `msg.type` is how an extension turns a page into a network capability.

import type { Model } from '../gateway/client'
import type { ClassifiedError } from '../gateway/errors'

export const MESSAGE_SOURCE = 'offgrid' as const

// Re-exported so UI contexts can type a reply WITHOUT importing src/shared/gateway/**.
// That import is blocked by eslint and by the import graph, and deliberately so: the rule
// is about runtime capability, but routing the types through the messaging contract is
// the honest fix rather than an exemption. The popup's dependency really is "the message
// contract", not "the gateway client" — it just happens to need the shapes the worker
// sends back.
export type { Model, ClassifiedError }

/** What the worker returns for a `probe` request. */
export type ProbeResult =
  | { readonly reachable: true; readonly models: Model[] }
  | { readonly reachable: false; readonly error: ClassifiedError }

// One-shot request/response only. Streaming chat does NOT live here — it needs a
// long-lived channel, and lives in ./port.ts. Keeping the two apart means neither
// validator has to reason about the other's frames.
export type Request =
  /** Is the gateway up, and what models are installed? */
  | { readonly type: 'probe' }
  | { readonly type: 'listModels' }
  /** Extract readable text from the active tab. Requires an activeTab grant. */
  | { readonly type: 'pageText' }
  /** Screenshot the visible area of the active tab. Requires an activeTab grant. */
  | { readonly type: 'capture' }

/** Result of a `pageText` request. */
export type PageTextResult =
  | {
      readonly ok: true
      readonly title: string
      readonly url: string
      readonly text: string
      readonly truncated: boolean
    }
  | { readonly ok: false; readonly reason: string }

/** Result of a `capture` request. */
export type CaptureResult =
  | { readonly ok: true; readonly dataUrl: string; readonly bytes: number }
  | { readonly ok: false; readonly reason: string }

export interface Envelope<T> {
  readonly source: typeof MESSAGE_SOURCE
  readonly payload: T
}

export function envelope<T>(payload: T): Envelope<T> {
  return { source: MESSAGE_SOURCE, payload }
}

const REQUEST_TYPES = new Set(['probe', 'listModels', 'pageText', 'capture'])

/**
 * Validate an inbound message. Returns null for anything that is not ours or not
 * well-formed — the caller ignores it rather than throwing, because other extensions and
 * the page itself can put arbitrary objects on this channel.
 */
export function parseRequest(raw: unknown): Request | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; payload?: unknown }
  if (env.source !== MESSAGE_SOURCE) {
    return null
  }

  const payload = env.payload
  if (typeof payload !== 'object' || payload === null) {
    return null
  }

  const type = (payload as { type?: unknown }).type
  if (typeof type !== 'string' || !REQUEST_TYPES.has(type)) {
    return null
  }

  // Every request in this union is a bare tag with no payload fields, so validating the
  // tag IS the full validation. Returning the narrowed literal rather than casting the
  // caller's object means no attacker-supplied extra properties ride along into the worker.
  return { type } as Request
}
