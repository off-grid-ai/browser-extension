// What the side panel's writing review asks the worker, and what the worker asks the page's
// content script to write back. Only our own pages send the first; only the worker sends the
// second. Pure.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import {
  MAX_WRITING_CHARS,
  parseFeedback,
  parseRewriteCall,
  parseStreamRead,
  type RewriteCall,
  type StreamRead,
  type ScribeRequest
} from './contracts'
import type { FieldTarget } from './review-route'
import type { Selected } from './selection'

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
  /**
   * A rich box's text rewritten as light Markdown: it goes back formatted, never flat. The whole
   * box, or the span given (a passage the review structured).
   */
  | {
      readonly kind: 'formatted'
      readonly expect: string
      readonly markdown: string
      readonly start?: number
      readonly end?: number
    }

/** A change to part of the box, not all of it. */
export const isPartChange = (change: FieldChange): boolean =>
  change.kind === 'span' || (change.kind === 'formatted' && change.start !== undefined)

export type WritingPanelRequest =
  | { readonly type: 'writing.review'; readonly text: string }
  | ({ readonly type: 'writing.rewrite' } & RewriteCall)
  | ({ readonly type: 'writing.rewriteStart' } & RewriteCall)
  | ({ readonly type: 'writing.rewriteRead' } & StreamRead)
  | { readonly type: 'writing.rewriteCancel'; readonly id: string }
  /** The box the person is in on the active tab, for Writing opened from the nav. */
  | { readonly type: 'writing.focused' }
  /** "Turn on" for a site Scribe is off on, from the Writing screen. */
  | { readonly type: 'writing.siteOn'; readonly site: string }
  /** Accepted or Wrong in the review: the same learning as the page's card. */
  | { readonly type: 'writing.feedback'; readonly entry: Feedback }
  | {
      readonly type: 'writing.apply'
      readonly target: FieldTarget
      readonly change: FieldChange
    }

export type Feedback = Omit<Extract<ScribeRequest, { type: 'scribe.feedback' }>, 'type'>

/** The worker's message to the content script in the target frame. */
export interface ScribeApply {
  readonly type: 'scribe.apply'
  readonly change: FieldChange
}

/**
 * Done, with the box's text (and Markdown, for a rich box) as it is now, or why not. A change to
 * part of the box also says where that part is now and, in a rich box, its Markdown: the panel
 * keeps working on a selection after it is replaced.
 */
export type ApplyResult =
  | {
      readonly ok: true
      readonly text: string
      readonly markdown?: string
      readonly span?: { readonly start: number; readonly end: number; readonly markdown?: string }
    }
  | { readonly ok: false; readonly reason: 'changed' | 'gone' }

const isText = (v: unknown, min = 1): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= MAX_WRITING_CHARS

const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0

function parseFormatted(c: Record<string, unknown>): FieldChange | null {
  const span =
    isIndex(c.start) && isIndex(c.end) && c.end > c.start ? { start: c.start, end: c.end } : {}
  return isText(c.expect, 0) && isText(c.markdown)
    ? { kind: 'formatted', expect: c.expect, markdown: c.markdown, ...span }
    : null
}

export function parseFieldChange(raw: unknown): FieldChange | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const c = raw as Record<string, unknown>
  if (c.kind === 'formatted') {
    return parseFormatted(c)
  }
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
  // Own keys only: a type like "constructor" must not reach Object's prototype.
  const type = p.type as string
  return Object.hasOwn(PANEL_PARSERS, type) ? (PANEL_PARSERS[type]?.(p) ?? null) : null
}

function parseFeedbackRequest(p: Record<string, unknown>): WritingPanelRequest | null {
  const raw = typeof p.entry === 'object' && p.entry !== null ? p.entry : {}
  const parsed = parseFeedback(raw as Record<string, unknown>)
  if (parsed?.type !== 'scribe.feedback') {
    return null
  }
  const { rule, category, original, suggested, accepted } = parsed
  return { type: 'writing.feedback', entry: { rule, category, original, suggested, accepted } }
}

const PANEL_PARSERS: Record<string, (p: Record<string, unknown>) => WritingPanelRequest | null> = {
  'writing.review': (p) => (isText(p.text) ? { type: 'writing.review', text: p.text } : null),
  'writing.rewrite': (p) => {
    const call = parseRewriteCall(p)
    return call ? { type: 'writing.rewrite', ...call } : null
  },
  'writing.rewriteStart': (p) => {
    const call = parseRewriteCall(p)
    return call ? { type: 'writing.rewriteStart', ...call } : null
  },
  'writing.rewriteRead': (p) => {
    const read = parseStreamRead(p)
    return read ? { type: 'writing.rewriteRead', ...read } : null
  },
  'writing.rewriteCancel': (p) => {
    const read = parseStreamRead(p)
    return read ? { type: 'writing.rewriteCancel', id: read.id } : null
  },
  'writing.focused': () => ({ type: 'writing.focused' }),
  'writing.siteOn': (p) =>
    typeof p.site === 'string' && /^[\w.-]{1,253}$/.test(p.site)
      ? { type: 'writing.siteOn', site: p.site }
      : null,
  'writing.feedback': parseFeedbackRequest,
  'writing.apply': (p) => {
    const target = parseTarget(p.target)
    const change = parseFieldChange(p.change)
    return target && change ? { type: 'writing.apply', target, change } : null
  }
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

/** The worker asks the active tab's page for its focused box. */
export const SCRIBE_FOCUSED = 'scribe.focused'

export function isScribeFocused(raw: unknown): boolean {
  const env = (typeof raw === 'object' && raw !== null ? raw : {}) as {
    source?: unknown
    payload?: { type?: unknown } | null
  }
  return env.source === MESSAGE_SOURCE && env.payload?.type === SCRIBE_FOCUSED
}

/**
 * What the Writing screen gets: the focused box (or its selection, with its span), where to write
 * back (absent for page text outside a box), and whether Scribe is off there.
 */
export interface FocusedReply {
  readonly text: string
  readonly markdown?: string
  readonly site: string
  readonly off: boolean
  readonly target?: FieldTarget
  readonly span?: Selected
}
