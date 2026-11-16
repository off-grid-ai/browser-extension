// What a page's content script may ask the worker for Scribe, and what it gets back. Kept apart
// from the panel's contract and as small as the in-field vault's (shared/inline/contracts.ts):
// a content script lives in a page the user does not control.
//
// The site is never taken from the request: the worker uses the browser's record of the frame.
// Text goes only to the paired desktop over the sealed bridge, and is never logged.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import {
  composeRewriteRequest,
  parseRewriteApiRequest,
  softerRequest,
  type RewriteApiRequest,
  type RewriteLayout,
  type ToneReading,
  type WordingAction
} from '@offgrid/writing'
import { ISSUE_CATEGORIES, type Issue, type IssueCategory } from './issue'

/** The most text one request may carry: a long email, not a whole page. */
export const MAX_WRITING_CHARS = 20_000

export type ScribeRequest =
  /** May Scribe run in this frame, and is the desktop there? */
  | { readonly type: 'scribe.state' }
  /** A text box got focus here: inject Scribe's bundle into this frame. */
  | { readonly type: 'scribe.load' }
  /** Which chat model "Load model" would load, by name, for the Improve chip's no-model line. */
  | { readonly type: 'scribe.modelToLoad' }
  /** The Improve chip appeared for a field: start the chat model now, and say if it is warming. */
  | { readonly type: 'scribe.warm' }
  /** "Load model" on the chip: the desktop loads it. `isTrusted` is the click's. */
  | { readonly type: 'scribe.loadModel'; readonly isTrusted: boolean }
  /** The live check (rules and spelling), run by the extension's one checker in the worker. */
  | { readonly type: 'scribe.check'; readonly text: string }
  /** The grammar model's issues for finished sentences. */
  | { readonly type: 'scribe.grammar'; readonly text: string }
  /** One version of the text; "Another version" asks again. */
  | ({ readonly type: 'scribe.rewrite' } & RewriteCall)
  /** The same, streamed: start, read from an offset, cancel (./stream.ts). */
  | ({ readonly type: 'scribe.rewriteStart' } & RewriteCall)
  | ({ readonly type: 'scribe.rewriteRead' } & StreamRead)
  | { readonly type: 'scribe.rewriteCancel'; readonly id: string }
  /** The model's tone reading, when the instant one in the page is unsure. */
  | { readonly type: 'scribe.tone'; readonly text: string }
  /**
   * A fix accepted, or "Wrong", so the desktop learns. Only the flagged span and the fix, never
   * the text around it.
   */
  | {
      readonly type: 'scribe.feedback'
      readonly rule: string
      readonly category: IssueCategory
      readonly original: string
      readonly suggested: string
      readonly accepted: boolean
    }
  /** Add to dictionary, or its Undo (`known: false`). */
  | { readonly type: 'scribe.teach'; readonly word: string; readonly known: boolean }
  /** "Not on this site" from the card, or turning it back on. `isTrusted` is the click's. */
  | { readonly type: 'scribe.siteOff'; readonly isTrusted: boolean }
  | { readonly type: 'scribe.siteOn'; readonly isTrusted: boolean }
  /** Full review of this text in the side panel. `isTrusted` is the click's. */
  | {
      readonly type: 'scribe.review'
      readonly text: string
      /** The box as light Markdown, for a rich box: the panel shows it formatted. */
      readonly markdown?: string
      readonly isTrusted: boolean
    }
  /** "Open Off Grid": the panel's desktop screen. `isTrusted` is the click's. */
  | { readonly type: 'scribe.openDesktop'; readonly isTrusted: boolean }

/**
 * What a picker asks for: what to do, in which tone, with which layout. The three combine; the
 * ids are @offgrid/writing's, the same the ui-library's picker reports.
 */
export interface RewriteParts {
  readonly action?: WordingAction | null
  readonly tone?: string | null
  readonly layout?: RewriteLayout
  /** What the writer wants the text to do, in their own words. */
  readonly direction?: string | null
}

/** The ui-library picker's request for a choice, and back: the same parts. */
export function pickerRequest(parts: RewriteParts): {
  action?: string
  tone?: string
  layout: RewriteLayout
  direction?: string
} {
  return {
    ...(parts.action ? { action: parts.action } : {}),
    ...(parts.tone ? { tone: parts.tone } : {}),
    layout: parts.layout ?? 'auto',
    ...(parts.direction ? { direction: parts.direction } : {})
  }
}

export function partsFrom(request: {
  readonly action?: string
  readonly tone?: string
  readonly layout: RewriteLayout
  readonly direction?: string
}): RewriteParts {
  // The worker's parse (shared's) refuses an action it does not know.
  return {
    action: (request.action as WordingAction | undefined) ?? null,
    tone: request.tone ?? null,
    layout: request.layout,
    ...(request.direction ? { direction: request.direction } : {})
  }
}

/** Rewrite, the chip and the Improve chip start here; the picker changes any part. */
export const IMPROVE: RewriteParts = { action: 'improve', layout: 'auto' }
/** The tone glyph's one tap on a harsh draft: the same point, said more kindly (shared's own). */
export const SOFTER: RewriteParts = { tone: softerRequest('').tone ?? null, layout: 'auto' }
/** "Make a list" on a wall of text: laid out in the person's own words, never reworded. */
export const LAY_OUT: RewriteParts = { layout: 'lay-out' }

/**
 * One rewrite: shared's request (action, tone and layout composed by composeRewriteRequest, the
 * text around a paragraph as `context`, the versions already shown as `previous`), plus
 * `markdown`: the text is light Markdown from a rich box, and the version comes back so.
 */
export type RewriteCall = Pick<
  RewriteApiRequest,
  'text' | 'action' | 'tone' | 'layout' | 'context' | 'previous' | 'direction'
> & { readonly markdown?: boolean }

/** The call for a picker's choice, or null when it asks for nothing. */
export function rewriteCall(
  text: string,
  parts: RewriteParts,
  more: Pick<RewriteCall, 'context' | 'previous' | 'markdown'> = {}
): RewriteCall | null {
  const req = composeRewriteRequest({
    text,
    action: parts.action ?? null,
    tone: parts.tone ?? null,
    ...(parts.layout ? { layout: parts.layout } : {}),
    ...(parts.direction ? { direction: parts.direction } : {}),
    ...(more.context ? { context: more.context } : {}),
    ...(more.previous?.length ? { previous: [...more.previous] } : {})
  })
  return req ? { ...pickCall(req), ...(more.markdown ? { markdown: true } : {}) } : null
}

function pickCall(r: RewriteApiRequest): RewriteCall {
  return {
    text: r.text,
    action: r.action,
    ...(r.tone ? { tone: r.tone } : {}),
    ...(r.layout ? { layout: r.layout } : {}),
    ...(r.context ? { context: r.context } : {}),
    ...(r.direction ? { direction: r.direction } : {}),
    ...(r.previous?.length ? { previous: r.previous.slice(0, MAX_VERSIONS) } : {})
  }
}

/** One read of a streamed version: its id and the length already shown. */
export interface StreamRead {
  readonly id: string
  readonly from: number
}

const STREAM_ID = /^[\w:-]{1,128}$/

/** The id (and offset) of a streamed version's read or cancel, or null. */
export function parseStreamRead(p: Record<string, unknown>): StreamRead | null {
  const from = p.from ?? 0
  return typeof p.id === 'string' &&
    STREAM_ID.test(p.id) &&
    Number.isInteger(from) &&
    (from as number) >= 0
    ? { id: p.id, from: from as number }
    : null
}

/** At most this many versions of one text. */
export const MAX_VERSIONS = 3

/** Why the desktop part of Scribe is not there. */
export type ScribeAway = 'offline' | 'not_paired' | 'pro_required'

export type ScribeState =
  | {
      readonly state: 'on'
      /** All-sites access is granted: no need to ask from the badge. */
      readonly allSites: boolean
    }
  /** The person turned Scribe off here; draw nothing. */
  | { readonly state: 'off' }
  | { readonly state: 'away'; readonly reason: ScribeAway }

export type GrammarResult =
  | { readonly ok: true; readonly issues: readonly Issue[] }
  | { readonly ok: false; readonly reason: WritingFailure }

export type RewriteResult =
  | { readonly ok: true; readonly options: readonly string[] }
  | { readonly ok: false; readonly reason: WritingFailure }

export type ToneResult =
  | { readonly ok: true; readonly tone: ToneReading | null }
  | { readonly ok: false; readonly reason: WritingFailure }

/** What can stop a desktop writing call, in the words the card shows (./copy.ts). */
export type WritingFailure = ScribeAway | 'no_model' | 'grammar_downloading' | 'failed'

const BARE = new Set(['scribe.state', 'scribe.load', 'scribe.modelToLoad', 'scribe.warm'])
const TRUSTED_CLICK = new Set([
  'scribe.siteOff',
  'scribe.siteOn',
  'scribe.openDesktop',
  'scribe.loadModel'
])

const isText = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_WRITING_CHARS

/** A flagged span or its fix: one word or a short phrase, never a paragraph. */
const isSpan = (v: unknown): v is string => typeof v === 'string' && v.length <= 200

export function parseFeedback(p: Record<string, unknown>): ScribeRequest | null {
  const { rule, category, original, suggested, accepted } = p
  const valid =
    typeof rule === 'string' &&
    rule.length <= 64 &&
    ISSUE_CATEGORIES.includes(category as IssueCategory) &&
    isSpan(original) &&
    isSpan(suggested) &&
    typeof accepted === 'boolean'
  return valid
    ? {
        type: 'scribe.feedback',
        rule,
        category: category as IssueCategory,
        original,
        suggested,
        accepted
      }
    : null
}

function parseTeach(p: Record<string, unknown>): ScribeRequest | null {
  return typeof p.word === 'string' &&
    p.word.length > 0 &&
    p.word.length <= 64 &&
    typeof p.known === 'boolean'
    ? { type: 'scribe.teach', word: p.word, known: p.known }
    : null
}

/**
 * The rewrite fields of a request, or null; shared with the panel's contract. Shared's parser
 * checks the request itself, so an unknown action or a bad tone never reaches the desktop.
 */
export function parseRewriteCall(p: Record<string, unknown>): RewriteCall | null {
  if (!isText(p.text)) {
    return null
  }
  const context =
    typeof p.context === 'string' && p.context.length <= MAX_WRITING_CHARS ? p.context : undefined
  const previous = Array.isArray(p.previous) ? p.previous.filter(isText) : []
  const parsed = parseRewriteApiRequest({
    text: p.text,
    action: p.action,
    tone: p.tone,
    layout: p.layout,
    ...(typeof p.direction === 'string' ? { direction: p.direction } : {}),
    ...(context ? { context } : {}),
    ...(previous.length ? { previous } : {})
  })
  if ('error' in parsed) {
    return null
  }
  return { ...pickCall(parsed.request), ...(p.markdown === true ? { markdown: true } : {}) }
}

function parseWithText(p: Record<string, unknown>): ScribeRequest | null {
  if (!isText(p.text)) {
    return null
  }
  if (p.type === 'scribe.grammar' || p.type === 'scribe.tone' || p.type === 'scribe.check') {
    return { type: p.type, text: p.text }
  }
  if (p.type === 'scribe.rewrite' || p.type === 'scribe.rewriteStart') {
    const call = parseRewriteCall(p)
    return call ? { type: p.type, ...call } : null
  }
  if (p.type === 'scribe.review' && typeof p.isTrusted === 'boolean') {
    const markdown = isText(p.markdown) ? { markdown: p.markdown } : {}
    return { type: 'scribe.review', text: p.text, ...markdown, isTrusted: p.isTrusted }
  }
  return null
}

export function parseScribeRequest(raw: unknown): ScribeRequest | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; payload?: unknown }
  const p = env.payload as Record<string, unknown> | null
  if (env.source !== MESSAGE_SOURCE || typeof p !== 'object' || p === null) {
    return null
  }
  if (BARE.has(p.type as string)) {
    return { type: p.type } as ScribeRequest
  }
  if (TRUSTED_CLICK.has(p.type as string)) {
    return typeof p.isTrusted === 'boolean'
      ? ({ type: p.type, isTrusted: p.isTrusted } as ScribeRequest)
      : null
  }
  const parse = PARSERS[p.type as string]
  return parse && Object.hasOwn(PARSERS, p.type as string) ? parse(p) : parseWithText(p)
}

function streamRequest(p: Record<string, unknown>): ScribeRequest | null {
  const read = parseStreamRead(p)
  if (!read) {
    return null
  }
  return p.type === 'scribe.rewriteRead'
    ? { type: 'scribe.rewriteRead', ...read }
    : { type: 'scribe.rewriteCancel', id: read.id }
}

/** The requests with their own fields; the rest carry text (parseWithText). */
const PARSERS: Record<string, (p: Record<string, unknown>) => ScribeRequest | null> = {
  'scribe.feedback': parseFeedback,
  'scribe.teach': parseTeach,
  'scribe.rewriteRead': streamRequest,
  'scribe.rewriteCancel': streamRequest
}

/** Where the worker loads the word list from, inside the extension (vite.config.ts emits it). */
export const WORD_LIST_PATH = 'english-words.txt'

/** The framed "Check writing on every site" page (src/scribe-access), as the manifest lists it. */
export const SCRIBE_ACCESS_PATH = 'src/scribe-access/index.html'
