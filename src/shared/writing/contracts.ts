// What a page's content script may ask the worker for Scribe, and what it gets back. Kept apart
// from the panel's contract and as small as the in-field vault's (shared/inline/contracts.ts):
// a content script lives in a page the user does not control.
//
// The site is never taken from the request: the worker uses the browser's record of the frame.
// Text goes only to the paired desktop over the sealed bridge, and is never logged.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import type { ToneReading } from '@offgrid/writing'
import { ISSUE_CATEGORIES, type Issue, type IssueCategory } from './issue'

/** The most text one request may carry: a long email, not a whole page. */
export const MAX_WRITING_CHARS = 20_000

/**
 * The ways to rewrite, by the ids the ui-library's PARAGRAPH_MODES uses (the same in the desktop
 * app and Notes), plus Softer for the tone glyph's one tap.
 */
export const REWRITE_MODES = [
  'improve',
  'clearer',
  'shorter',
  'formal',
  'casual',
  'persuasive',
  'structure',
  'softer'
] as const
export type RewriteMode = (typeof REWRITE_MODES)[number]

export type ScribeRequest =
  /** May Scribe run in this frame, and is the desktop there? */
  | { readonly type: 'scribe.state' }
  /** A text box got focus here: inject Scribe's bundle into this frame. */
  | { readonly type: 'scribe.load' }
  /** Which chat model "Load model" would load, by name, for the Improve chip's no-model line. */
  | { readonly type: 'scribe.modelToLoad' }
  /**
   * The Improve chip appeared for a field: start the chat model now (once per field), or with
   * `poll`, only ask whether it is still warming.
   */
  | { readonly type: 'scribe.warm'; readonly poll: boolean }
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
 * One rewrite. `context` is the text around a paragraph, so the version fits what comes before
 * and after. `markdown`: the text is light Markdown (./markdown.ts) from a rich box, and the
 * version must keep its lists, bold, italics and links.
 */
export interface RewriteCall {
  readonly text: string
  readonly mode: RewriteMode
  readonly context?: string
  readonly markdown?: boolean
  /** "Another version": the versions already shown, so the next one differs. */
  readonly previous?: readonly string[]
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

const BARE = new Set(['scribe.state', 'scribe.load', 'scribe.modelToLoad'])
const TRUSTED_CLICK = new Set([
  'scribe.siteOff',
  'scribe.siteOn',
  'scribe.openDesktop',
  'scribe.loadModel'
])

const isText = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_WRITING_CHARS

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v)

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

/** The rewrite fields of a request, or null; shared with the panel's contract. */
export function parseRewriteCall(p: Record<string, unknown>): RewriteCall | null {
  if (!isText(p.text) || !oneOf(REWRITE_MODES, p.mode)) {
    return null
  }
  const context =
    typeof p.context === 'string' && p.context.length <= MAX_WRITING_CHARS ? p.context : undefined
  const previous = Array.isArray(p.previous) ? p.previous.filter(isText).slice(0, MAX_VERSIONS) : []
  return {
    text: p.text,
    mode: p.mode,
    ...(context ? { context } : {}),
    ...(p.markdown === true ? { markdown: true } : {}),
    ...(previous.length ? { previous } : {})
  }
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
  'scribe.warm': (p) => ({ type: 'scribe.warm', poll: p.poll === true }),
  'scribe.feedback': parseFeedback,
  'scribe.teach': parseTeach,
  'scribe.rewriteRead': streamRequest,
  'scribe.rewriteCancel': streamRequest
}

/** Where the worker loads the word list from, inside the extension (vite.config.ts emits it). */
export const WORD_LIST_PATH = 'english-words.txt'

/** The framed "Check writing on every site" page (src/scribe-access), as the manifest lists it. */
export const SCRIBE_ACCESS_PATH = 'src/scribe-access/index.html'
