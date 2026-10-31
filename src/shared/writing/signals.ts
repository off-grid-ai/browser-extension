// The review's writing-standard signals from the desktop (shared's ReviewSignals), checked and
// turned into what the ui-library's ReviewPanel shows: the you:we meter, "So what?" claims and
// walls of text with their one-tap Structure. Pure.

import type { SoWhatItem, WallOfTextItem, YouWeCount } from '@offgrid/operator-ui/scribe'

export interface Span {
  readonly start: number
  readonly end: number
}

export interface WallOfText extends Span {
  readonly reason: 'long-paragraph' | 'inline-list'
  readonly words: number
  readonly items?: number
}

export interface SoWhat extends Span {
  readonly claim: string
  readonly why: string
  /** The paragraph rewritten benefit first; null when it cannot be said without inventing. */
  readonly rewrite: string | null
  /** The paragraph the rewrite replaces. */
  readonly paragraph: Span
}

export interface Signals {
  readonly youWe: YouWeCount | null
  readonly wallOfText: readonly WallOfText[]
  readonly soWhat: readonly SoWhat[]
}

export const NO_SIGNALS: Signals = { youWe: null, wallOfText: [], soWhat: [] }

const record = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}

function spanIn(raw: unknown, length: number): Span | null {
  if (!Array.isArray(raw) || raw.length !== 2) {
    return null
  }
  const [start, end] = raw as [unknown, unknown]
  return Number.isInteger(start) &&
    Number.isInteger(end) &&
    (start as number) >= 0 &&
    (end as number) > (start as number) &&
    (end as number) <= length
    ? { start: start as number, end: end as number }
    : null
}

function youWeOf(raw: unknown): YouWeCount | null {
  const r = record(raw)
  return typeof r.you === 'number' && typeof r.we === 'number'
    ? { you: r.you, we: r.we, ...(typeof r.target === 'number' ? { target: r.target } : {}) }
    : null
}

function wallOf(raw: unknown, length: number): WallOfText | null {
  const r = record(raw)
  const span = spanIn(r.span, length)
  const reason =
    r.reason === 'inline-list'
      ? 'inline-list'
      : r.reason === 'long-paragraph'
        ? 'long-paragraph'
        : null
  if (!span || !reason || typeof r.words !== 'number') {
    return null
  }
  return {
    ...span,
    reason,
    words: r.words,
    ...(typeof r.items === 'number' ? { items: r.items } : {})
  }
}

function soWhatOf(raw: unknown, length: number): SoWhat | null {
  const r = record(raw)
  const span = spanIn(r.span, length)
  const paragraph = spanIn(r.paragraphSpan, length) ?? span
  if (!span || !paragraph || typeof r.claim !== 'string' || typeof r.why !== 'string') {
    return null
  }
  const rewrite = typeof r.rewrite === 'string' && r.rewrite.trim() ? r.rewrite : null
  return { ...span, claim: r.claim, why: r.why, rewrite, paragraph }
}

const valid = <T>(list: unknown, read: (v: unknown) => T | null): T[] =>
  Array.isArray(list) ? list.map(read).filter((v): v is T => v !== null) : []

/** The signals from a review reply, checked against the text they were found in. */
export function parseSignals(raw: unknown, length: number): Signals {
  const r = record(raw)
  return {
    youWe: youWeOf(r.youWe),
    wallOfText: valid(r.wallOfText, (v) => wallOf(v, length)),
    soWhat: valid(r.soWhat, (v) => soWhatOf(v, length))
  }
}

const EXCERPT = 60

/** The start of a passage, cut at a word, not inside one. */
const excerptOf = (text: string, s: Span) => {
  const passage = text.slice(s.start, s.end).trim()
  if (passage.length <= EXCERPT) {
    return passage
  }
  const cut = passage.slice(0, EXCERPT)
  const space = cut.lastIndexOf(' ')
  return `${(space > EXCERPT / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** A wall of text as the review panel lists it, with why in one line. */
export function wallItem(text: string, w: WallOfText, index: number): WallOfTextItem {
  const why =
    w.reason === 'inline-list' && w.items
      ? `Inline list of ${w.items} items`
      : `Long paragraph, ${w.words} words`
  return { id: `wall:${index}:${w.start}`, excerpt: excerptOf(text, w), why }
}

/** A "So what?" claim as the review panel lists it. */
export function soWhatItem(s: SoWhat, index: number): SoWhatItem {
  return {
    id: `sowhat:${index}:${s.start}`,
    claim: s.claim,
    why: s.why,
    ...(s.rewrite ? { rewrite: s.rewrite } : {})
  }
}
