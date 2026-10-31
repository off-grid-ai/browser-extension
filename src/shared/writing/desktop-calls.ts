// Scribe's calls to the desktop, as the worker makes them, and their answers in the shapes the
// content script and panel read (./contracts.ts). The params follow `@offgrid/writing`'s
// /v1/writing/* contract, which the desktop serves behind the sealed bridge. Pure apart from the
// link it is given, so the failure mapping is tested with a fake link.

import {
  formatTargetFor,
  type Learned,
  type RewriteApiRequest,
  type ToneReading
} from '@offgrid/writing'
import type { DesktopLink } from '../desktop/link'
import { DesktopLinkError, DesktopRequestError } from '../desktop/link'
import { Unauthorized } from '../desktop/desktop-errors'
import type {
  GrammarResult,
  RewriteCall,
  RewriteMode,
  RewriteResult,
  ToneResult,
  WritingFailure
} from './contracts'
import { parseIssues, type Issue, type IssueCategory } from './issue'
import { parseSignals, type Signals } from './signals'

type WritingLink = Pick<DesktopLink, 'writing'>

/** The desktop's error codes (WritingErrorCode) and ours, in the card's words. */
const DESKTOP_CODES: Readonly<Record<string, WritingFailure>> = {
  'not-pro': 'pro_required',
  pro_required: 'pro_required',
  'no-model': 'no_model',
  no_model: 'no_model',
  unpaired: 'not_paired',
  'not-running': 'offline',
  grammar_downloading: 'grammar_downloading'
}

/** One word for why a call failed. Never the text it carried. */
export function writingFailure(error: unknown): WritingFailure {
  if (error instanceof Unauthorized) {
    return 'not_paired'
  }
  if (error instanceof DesktopLinkError) {
    return error.code === 'not_paired' ? 'not_paired' : 'failed'
  }
  if (error instanceof DesktopRequestError) {
    return DESKTOP_CODES[error.code] ?? 'failed'
  }
  return error instanceof Error && error.message === 'desktop_unavailable' ? 'offline' : 'failed'
}

const MAX_OPTIONS = 3

/**
 * Issues without the grammar model's. Its suggestions are off on the desktop (they were junk
 * fixes); this keeps any that still arrive, from an older desktop, out of the page and the review.
 */
export function withoutModel(raw: unknown): unknown[] {
  return Array.isArray(raw)
    ? raw.filter((i) => (i as { source?: unknown } | null)?.source !== 'model')
    : []
}

/**
 * The text as the grammar model reads it: curly quotes as straight ones, which it was trained on
 * (a curly "what’s" reads to it as an error). One character for one, so every offset holds.
 */
export const forModel = (text: string): string =>
  text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')

export async function grammar(link: WritingLink, text: string): Promise<GrammarResult> {
  try {
    const reply = (await link.writing('grammar', { text: forModel(text), mode: 'live' })) as {
      issues?: unknown
      grammarModel?: { state?: unknown }
    } | null
    if (reply?.grammarModel?.state === 'downloading') {
      return { ok: false, reason: 'grammar_downloading' }
    }
    return { ok: true, issues: parseIssues(withoutModel(reply?.issues), text.length) }
  } catch (error) {
    return { ok: false, reason: writingFailure(error) }
  }
}

/** Each way to rewrite, as the desktop's rewrite action (shared's writing standard). */
const REWRITE_REQUEST: Record<RewriteMode, Pick<RewriteApiRequest, 'action' | 'tone'>> = {
  improve: { action: 'improve' },
  clearer: { action: 'simplify' },
  shorter: { action: 'shorten' },
  formal: { action: 'tone', tone: 'formal' },
  casual: { action: 'tone', tone: 'friendly' },
  persuasive: { action: 'persuasive' },
  structure: { action: 'structure' },
  softer: { action: 'tone', tone: 'softer' }
}

/**
 * The desktop's RewriteApiRequest for one version. `surface` is the site: it picks the style
 * guide and, for Structure, the format (shared's formatTargetFor). A rich box's Markdown always
 * comes back as Markdown, since the extension writes it back as formatted HTML.
 */
export function rewriteParams(call: RewriteCall, surface?: string): RewriteApiRequest {
  const format = call.markdown ? 'markdown' : formatTargetFor(surface)
  return {
    text: call.text,
    options: 1,
    ...REWRITE_REQUEST[call.mode],
    ...(surface ? { surface } : {}),
    ...(call.mode === 'structure' || call.markdown ? { format } : {}),
    ...(call.previous?.length ? { previous: [...call.previous] } : {}),
    ...(call.context ? { context: call.context } : {})
  } as RewriteApiRequest
}

/** One version at a time: quicker to the first word; "Another version" asks again. */
export async function rewrite(
  link: WritingLink,
  call: RewriteCall,
  surface?: string
): Promise<RewriteResult> {
  try {
    const reply = (await link.writing('rewrite', { ...rewriteParams(call, surface) })) as {
      options?: unknown
    } | null
    const options = Array.isArray(reply?.options)
      ? reply.options
          .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
          .slice(0, MAX_OPTIONS)
      : []
    return options.length ? { ok: true, options } : { ok: false, reason: 'failed' }
  } catch (error) {
    return { ok: false, reason: writingFailure(error) }
  }
}

const TONE_LABELS = new Set([
  'neutral',
  'friendly',
  'formal',
  'casual',
  'confident',
  'hesitant',
  'harsh'
])

function parseTone(raw: unknown): ToneReading | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const t = raw as Record<string, unknown>
  if (typeof t.label !== 'string' || !TONE_LABELS.has(t.label)) {
    return null
  }
  return {
    label: t.label as ToneReading['label'],
    harsh: t.harsh === true,
    confidence: typeof t.confidence === 'number' ? t.confidence : 0.5,
    signals: Array.isArray(t.signals) ? t.signals.filter((x) => typeof x === 'string') : [],
    source: t.source === 'heuristic' ? 'heuristic' : 'llm'
  }
}

/** The loaded model's reading of the tone, for when the instant one is unsure. */
export async function tone(link: WritingLink, text: string): Promise<ToneResult> {
  try {
    const reply = (await link.writing('tone', { text, deep: true })) as { tone?: unknown } | null
    return { ok: true, tone: parseTone(reply?.tone) }
  } catch (error) {
    return { ok: false, reason: writingFailure(error) }
  }
}

export type ReviewResult =
  | {
      readonly ok: true
      readonly score: number | null
      readonly issues: readonly Issue[]
      /** The writing standard's signals: you:we, "So what?", walls of text. */
      readonly signals: Signals
    }
  | { readonly ok: false; readonly reason: WritingFailure }

/** The full review: every category, with a score out of 100 when the desktop gives one. */
export async function review(link: WritingLink, text: string): Promise<ReviewResult> {
  try {
    const reply = (await link.writing('review', {
      text: forModel(text),
      mode: 'review',
      soWhat: true
    })) as { score?: unknown; issues?: unknown; signals?: unknown } | null
    const score =
      typeof reply?.score === 'number' && reply.score >= 0 && reply.score <= 100
        ? Math.round(reply.score)
        : null
    return {
      ok: true,
      score,
      issues: parseIssues(withoutModel(reply?.issues), text.length),
      signals: parseSignals(reply?.signals, text.length)
    }
  } catch (error) {
    return { ok: false, reason: writingFailure(error) }
  }
}

/** What "Wrong" taught, as the desktop reports it; null when it learned nothing it can name. */
export function parseLearned(raw: unknown): Learned | null {
  const l = (raw as { learned?: unknown } | null)?.learned as Record<string, unknown> | null
  if (l?.kind === 'term' && typeof l.term === 'string') {
    return { kind: 'term', term: l.term.slice(0, 64) }
  }
  if (l?.kind === 'rule-muted' && typeof l.ruleId === 'string') {
    return { kind: 'rule-muted', ruleId: l.ruleId.slice(0, 64) }
  }
  return null
}

/** The desktop's FeedbackRequest. Learning never blocks the person: a failure is null. */
export async function feedback(
  link: WritingLink,
  entry: {
    rule: string
    category: IssueCategory
    original: string
    suggested: string
    accepted: boolean
  }
): Promise<Learned | null> {
  const { rule, ...rest } = entry
  return parseLearned(await link.writing('feedback', { ...rest, ruleId: rule }).catch(() => null))
}

const MAX_WORDS = 5000

const wordsOf = (reply: unknown): string[] => {
  const words = (reply as { words?: unknown } | null)?.words
  return Array.isArray(words)
    ? words.filter((w): w is string => typeof w === 'string' && w.length <= 64).slice(0, MAX_WORDS)
    : []
}

/** The person's own words, so the local check never flags them. Empty when unknown. */
export async function dictionary(link: WritingLink): Promise<string[]> {
  try {
    return wordsOf(await link.writing('dictionary', {}))
  } catch {
    return []
  }
}

/**
 * Add a word to the person's dictionary, or take it back (the desktop's teach-term). Resolves to
 * whether the desktop now knows it; null when it did not answer.
 */
export async function teach(
  link: WritingLink,
  word: string,
  known: boolean
): Promise<boolean | null> {
  const params = known ? { term: word } : { term: word, remove: true }
  const reply = (await link.writing('dictionary', params).catch(() => null)) as {
    known?: unknown
  } | null
  return typeof reply?.known === 'boolean' ? reply.known : null
}

/** A streamed rewrite has started on the desktop, or the answer came whole (an older desktop). */
export type RewriteStart =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: true; readonly whole: RewriteResult }
  | { readonly ok: false; readonly reason: WritingFailure }

/** A desktop that does not know rewriteStart answers the op as a bad request. */
const NO_STREAMING = new Set(['bad-request', 'invalid', 'unknown_op', 'method_not_found'])

/**
 * Start one streamed version (the desktop's rewriteStart). On a desktop without streaming, the
 * whole version comes back from the plain rewrite op instead.
 */
export async function startRewrite(
  link: WritingLink,
  call: RewriteCall,
  surface?: string
): Promise<RewriteStart> {
  try {
    const reply = (await link.writing('rewriteStart', { ...rewriteParams(call, surface) })) as {
      id?: unknown
    } | null
    if (typeof reply?.id === 'string' && reply.id) {
      return { ok: true, id: reply.id }
    }
  } catch (error) {
    const code = error instanceof DesktopRequestError ? error.code : ''
    if (!NO_STREAMING.has(code)) {
      return { ok: false, reason: writingFailure(error) }
    }
  }
  return { ok: true, whole: await rewrite(link, call, surface) }
}

/** What a read of a streamed version gives: new text since `from` (all of it when done). */
export interface RewriteChunk {
  readonly text: string
  /** Pass as the next read's `from`. */
  readonly length: number
  readonly done: boolean
  /** The version is being redone (its shape changed): drop what was shown. */
  readonly reset: boolean
  /** How many times the desktop has restarted this version to keep its shape. */
  readonly restarts?: number
  readonly failure?: WritingFailure
}

/** One rewriteRead reply as a chunk; `from` stands when the reply has no length. */
export function chunkOf(raw: unknown, from: number): RewriteChunk {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const failure =
    typeof r.error === 'string' && r.error
      ? writingFailure(new DesktopRequestError(r.error))
      : undefined
  return {
    text: typeof r.text === 'string' ? r.text : '',
    length: typeof r.length === 'number' ? r.length : from,
    done: r.done === true || failure !== undefined,
    reset: r.reset === true,
    ...(typeof r.restarts === 'number' ? { restarts: r.restarts } : {}),
    ...(failure ? { failure } : {})
  }
}

export async function readRewrite(
  link: WritingLink,
  id: string,
  from: number
): Promise<RewriteChunk> {
  try {
    return chunkOf(await link.writing('rewriteRead', { id, ...(from ? { from } : {}) }), from)
  } catch (error) {
    return { text: '', length: from, done: true, reset: false, failure: writingFailure(error) }
  }
}

/** Stop a streamed version: the picker closed or the person typed. */
export async function cancelRewrite(link: WritingLink, id: string): Promise<void> {
  await link.writing('rewriteCancel', { id }).catch(() => undefined)
}
