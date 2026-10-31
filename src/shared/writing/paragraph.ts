// The paragraph around the caret, for the Improve chip: which one, whether it is worth a
// rewrite, the text around it for context, and where the chip sits. Pure.

import type { Rect } from './geometry'

export interface Paragraph {
  readonly start: number
  readonly end: number
  readonly text: string
}

/** A paragraph worth one tap: two or more sentences, or a long single one. */
export const MIN_SENTENCES = 2
export const MIN_WORDS = 25
/** How much text on each side of the paragraph goes along as context. */
export const CONTEXT_CHARS = 600

const SENTENCE_END = /[.!?…]["'”’)\]]*(?=\s|$)/g

export function sentenceCount(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) {
    return 0
  }
  const ends = [...trimmed.matchAll(SENTENCE_END)]
  const last = ends.at(-1)
  const tail = last ? trimmed.slice(last.index + last[0].length).trim() : trimmed
  return ends.length + (tail ? 1 : 0)
}

export const wordCount = (text: string): number =>
  text.match(/\p{L}[\p{L}\p{M}'’-]*/gu)?.length ?? 0

/** The line the caret sits in, without its outer spaces, when it is worth improving. */
export function paragraphAt(text: string, caret: number): Paragraph | null {
  if (caret < 0 || caret > text.length) {
    return null
  }
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1
  const nextBreak = text.indexOf('\n', caret)
  const lineEnd = nextBreak === -1 ? text.length : nextBreak
  const line = text.slice(lineStart, lineEnd)
  const lead = line.length - line.trimStart().length
  const body = line.trim()
  const worth = sentenceCount(body) >= MIN_SENTENCES || wordCount(body) >= MIN_WORDS
  return worth ? { start: lineStart + lead, end: lineStart + lead + body.length, text: body } : null
}

/** The text on each side of the paragraph, so a rewrite keeps to what comes before and after. */
export function contextAround(text: string, p: Paragraph): string {
  const before = text.slice(Math.max(0, p.start - CONTEXT_CHARS), p.start)
  const after = text.slice(p.end, p.end + CONTEXT_CHARS)
  return `${before}[…]${after}`.trim()
}

export const CHIP = { width: 84, height: 24 } as const
const INSET = 6

/**
 * The chip sits inside the field's right edge, level with the paragraph's first line. Where that
 * would cover the badge, it moves above it. Null when the paragraph is out of view.
 */
export function chipRect(lines: readonly Rect[], field: Rect, badge: Rect | null): Rect | null {
  const first = lines[0]
  if (!first || field.width < CHIP.width * 2) {
    return null
  }
  const left = field.left + field.width - CHIP.width - INSET
  let top = first.top + (first.height - CHIP.height) / 2
  if (badge && top + CHIP.height > badge.top && top < badge.top + badge.height) {
    top = badge.top - CHIP.height - INSET
  }
  const inside = top >= field.top && top + CHIP.height <= field.top + field.height
  return inside ? { left, top, width: CHIP.width, height: CHIP.height } : null
}
