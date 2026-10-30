// Scribe's calls to the desktop, as the worker makes them, and their answers in the shapes the
// content script and panel read (./contracts.ts). Pure apart from the link it is given, so the
// failure mapping is tested with a fake link.

import type { DesktopLink } from '../desktop/link'
import { DesktopLinkError, DesktopRequestError } from '../desktop/link'
import { Unauthorized } from '../desktop/desktop-errors'
import type { GrammarResult, RewriteMode, RewriteResult, WritingFailure } from './contracts'
import type { FeedbackVerdict } from './contracts'
import { parseIssues, type Issue } from './issue'

type WritingLink = Pick<DesktopLink, 'writing'>

const DESKTOP_CODES: ReadonlySet<WritingFailure> = new Set([
  'pro_required',
  'no_model',
  'grammar_downloading'
])

/** One word for why a call failed. Never the text it carried. */
export function writingFailure(error: unknown): WritingFailure {
  if (error instanceof Unauthorized) {
    return 'not_paired'
  }
  if (error instanceof DesktopLinkError) {
    return error.code === 'not_paired' ? 'not_paired' : 'failed'
  }
  if (error instanceof DesktopRequestError) {
    return DESKTOP_CODES.has(error.code as WritingFailure)
      ? (error.code as WritingFailure)
      : 'failed'
  }
  return error instanceof Error && error.message === 'desktop_unavailable' ? 'offline' : 'failed'
}

const MAX_OPTIONS = 3

export async function grammar(link: WritingLink, text: string): Promise<GrammarResult> {
  try {
    const reply = (await link.writing('grammar', { text })) as { issues?: unknown } | null
    return { ok: true, issues: parseIssues(reply?.issues, text.length) }
  } catch (error) {
    return { ok: false, reason: writingFailure(error) }
  }
}

export async function rewrite(
  link: WritingLink,
  text: string,
  mode: RewriteMode
): Promise<RewriteResult> {
  try {
    const reply = (await link.writing('rewrite', { text, mode })) as { options?: unknown } | null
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

export type ReviewResult =
  | { readonly ok: true; readonly score: number | null; readonly issues: readonly Issue[] }
  | { readonly ok: false; readonly reason: WritingFailure }

/** The full review: every category, with a score out of 100 when the desktop gives one. */
export async function review(link: WritingLink, text: string): Promise<ReviewResult> {
  try {
    const reply = (await link.writing('review', { text })) as {
      score?: unknown
      issues?: unknown
    } | null
    const score =
      typeof reply?.score === 'number' && reply.score >= 0 && reply.score <= 100
        ? Math.round(reply.score)
        : null
    return { ok: true, score, issues: parseIssues(reply?.issues, text.length) }
  } catch (error) {
    return { ok: false, reason: writingFailure(error) }
  }
}

/** Fire and forget: learning never blocks the person. */
export async function feedback(
  link: WritingLink,
  entry: { rule: string; verdict: FeedbackVerdict; word?: string }
): Promise<void> {
  await link.writing('feedback', { ...entry }).catch(() => undefined)
}

const MAX_WORDS = 5000

/** The person's own words, so the local check never flags them. Empty when unknown. */
export async function dictionary(link: WritingLink): Promise<string[]> {
  try {
    const reply = (await link.writing('dictionary', {})) as { words?: unknown } | null
    return Array.isArray(reply?.words)
      ? reply.words
          .filter((w): w is string => typeof w === 'string' && w.length <= 64)
          .slice(0, MAX_WORDS)
      : []
  } catch {
    return []
  }
}
