// What a page's content script may ask the worker for Scribe, and what it gets back. Kept apart
// from the panel's contract and as small as the in-field vault's (shared/inline/contracts.ts):
// a content script lives in a page the user does not control.
//
// The site is never taken from the request: the worker uses the browser's record of the frame.
// Text goes only to the paired desktop over the sealed bridge, and is never logged.

import { MESSAGE_SOURCE } from '../messaging/contracts'
import type { Issue } from './issue'

/** The most text one request may carry: a long email, not a whole page. */
export const MAX_WRITING_CHARS = 20_000

export const REWRITE_MODES = ['improve', 'shorter', 'formal', 'casual', 'softer'] as const
export type RewriteMode = (typeof REWRITE_MODES)[number]

export type ScribeRequest =
  /** May Scribe run in this frame, and is the desktop there? */
  | { readonly type: 'scribe.state' }
  /** The grammar model's issues for finished sentences. */
  | { readonly type: 'scribe.grammar'; readonly text: string }
  /** Up to three rewrites of the text. */
  | { readonly type: 'scribe.rewrite'; readonly text: string; readonly mode: RewriteMode }
  /** Accept, Wrong or Add to dictionary, so the desktop learns. Never the text around it. */
  | {
      readonly type: 'scribe.feedback'
      readonly rule: string
      readonly verdict: FeedbackVerdict
      readonly word?: string
    }
  /** "Not on this site" from the card. `isTrusted` is the click's. */
  | { readonly type: 'scribe.siteOff'; readonly isTrusted: boolean }
  /** Full review of this text in the side panel. `isTrusted` is the click's. */
  | { readonly type: 'scribe.review'; readonly text: string; readonly isTrusted: boolean }
  /** "Open Off Grid": the panel's desktop screen. `isTrusted` is the click's. */
  | { readonly type: 'scribe.openDesktop'; readonly isTrusted: boolean }

export const FEEDBACK_VERDICTS = ['accepted', 'rejected', 'added'] as const
export type FeedbackVerdict = (typeof FEEDBACK_VERDICTS)[number]

/** Why the desktop part of Scribe is not there. */
export type ScribeAway = 'offline' | 'not_paired' | 'pro_required'

export type ScribeState =
  | {
      readonly state: 'on'
      /** Words the person taught it, so the local check never flags them. */
      readonly dictionary: readonly string[]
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

/** What can stop a desktop writing call, in the words the card shows (./copy.ts). */
export type WritingFailure = ScribeAway | 'no_model' | 'grammar_downloading' | 'failed'

const BARE = new Set(['scribe.state'])
const TRUSTED_CLICK = new Set(['scribe.siteOff', 'scribe.openDesktop'])

const isText = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_WRITING_CHARS

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v)

function parseFeedback(p: Record<string, unknown>): ScribeRequest | null {
  if (typeof p.rule !== 'string' || p.rule.length > 64 || !oneOf(FEEDBACK_VERDICTS, p.verdict)) {
    return null
  }
  const word = typeof p.word === 'string' && p.word.length <= 64 ? p.word : undefined
  return {
    type: 'scribe.feedback',
    rule: p.rule,
    verdict: p.verdict,
    ...(word ? { word } : {})
  }
}

function parseWithText(p: Record<string, unknown>): ScribeRequest | null {
  if (!isText(p.text)) {
    return null
  }
  if (p.type === 'scribe.grammar') {
    return { type: 'scribe.grammar', text: p.text }
  }
  if (p.type === 'scribe.rewrite' && oneOf(REWRITE_MODES, p.mode)) {
    return { type: 'scribe.rewrite', text: p.text, mode: p.mode }
  }
  if (p.type === 'scribe.review' && typeof p.isTrusted === 'boolean') {
    return { type: 'scribe.review', text: p.text, isTrusted: p.isTrusted }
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
  return p.type === 'scribe.feedback' ? parseFeedback(p) : parseWithText(p)
}

/** The framed "Check writing on every site" page (src/scribe-access), as the manifest lists it. */
export const SCRIBE_ACCESS_PATH = 'src/scribe-access/index.html'
