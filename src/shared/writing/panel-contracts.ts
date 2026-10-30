// What the side panel's writing review asks the worker, and what the worker asks the page's
// content script to write back. Only our own pages send the first; only the worker sends the
// second. Pure.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import { MAX_WRITING_CHARS, REWRITE_MODES, type RewriteMode } from './contracts'
import type { FieldTarget } from './review-route'

/** One change to the field: a span, checked against what it held, or the whole text. */
export type FieldChange =
  | {
      readonly kind: 'span'
      readonly start: number
      readonly end: number
      /** What the span held when the review read it; the page refuses if it changed. */
      readonly expect: string
      readonly text: string
    }
  | { readonly kind: 'all'; readonly expect: string; readonly text: string }

export type WritingPanelRequest =
  | { readonly type: 'writing.review'; readonly text: string }
  | { readonly type: 'writing.rewrite'; readonly text: string; readonly mode: RewriteMode }
  | {
      readonly type: 'writing.apply'
      readonly target: FieldTarget
      readonly change: FieldChange
    }

/** The worker's message to the content script in the target frame. */
export interface ScribeApply {
  readonly type: 'scribe.apply'
  readonly change: FieldChange
}

export type ApplyResult =
  { readonly ok: true } | { readonly ok: false; readonly reason: 'changed' | 'gone' }

const isText = (v: unknown, min = 1): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= MAX_WRITING_CHARS

const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0

export function parseFieldChange(raw: unknown): FieldChange | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const c = raw as Record<string, unknown>
  if (!isText(c.expect, 0) || !isText(c.text, 0)) {
    return null
  }
  if (c.kind === 'all') {
    return { kind: 'all', expect: c.expect, text: c.text }
  }
  return c.kind === 'span' && isIndex(c.start) && isIndex(c.end) && c.end >= c.start
    ? { kind: 'span', start: c.start, end: c.end, expect: c.expect, text: c.text }
    : null
}

function parseTarget(raw: unknown): FieldTarget | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const t = raw as Record<string, unknown>
  return isIndex(t.tabId) && isIndex(t.frameId) ? { tabId: t.tabId, frameId: t.frameId } : null
}

export function parseWritingPanelRequest(raw: unknown): WritingPanelRequest | null {
  const env = (typeof raw === 'object' && raw !== null ? raw : {}) as {
    source?: unknown
    payload?: unknown
  }
  const p = env.payload as Record<string, unknown> | null
  if (env.source !== MESSAGE_SOURCE || typeof p !== 'object' || p === null) {
    return null
  }
  if (p.type === 'writing.review' && isText(p.text)) {
    return { type: 'writing.review', text: p.text }
  }
  if (p.type === 'writing.rewrite' && isText(p.text) && typeof p.mode === 'string') {
    const mode = REWRITE_MODES.find((m) => m === p.mode)
    return mode ? { type: 'writing.rewrite', text: p.text, mode } : null
  }
  if (p.type === 'writing.apply') {
    const target = parseTarget(p.target)
    const change = parseFieldChange(p.change)
    return target && change ? { type: 'writing.apply', target, change } : null
  }
  return null
}

export function parseScribeApply(raw: unknown): ScribeApply | null {
  const env = (typeof raw === 'object' && raw !== null ? raw : {}) as {
    source?: unknown
    payload?: unknown
  }
  const p = env.payload as Record<string, unknown> | null
  if (env.source !== MESSAGE_SOURCE || p?.type !== 'scribe.apply') {
    return null
  }
  const change = parseFieldChange(p.change)
  return change ? { type: 'scribe.apply', change } : null
}
