// The selection chip: when the person selects text in a box Scribe checks, Scribe's actions show
// by the selection, one tap away. Which selections earn the chip and where it sits. Pure.

import type { Rect } from './geometry'
import { MAX_WRITING_CHARS } from './contracts'

export interface Selected {
  readonly start: number
  readonly end: number
}

/** A selection worth acting on: at least one word, within what one rewrite takes. */
export function selectionWorth(
  text: string,
  span: readonly [number, number] | null
): Selected | null {
  if (!span) {
    return null
  }
  const [start, end] = span
  const picked = text.slice(start, end)
  if (end <= start || end - start > MAX_WRITING_CHARS || !/\p{L}/u.test(picked)) {
    return null
  }
  return { start, end }
}

/** The ui-library's chip: its mark, "Rewrite" and the shortcut, one control high. */
export const SELECTION_CHIP = { width: 132, height: 34 } as const
const GAP = 6

/**
 * The chip sits just past the selection's last line, level with it, so the eye that just finished
 * selecting lands on it. With no room on the right it sits above the first line's start; with no
 * room above either, below the last line. Always inside the view. Null when nothing is drawn.
 */
export function selectionChipRect(
  lines: readonly Rect[],
  view: { readonly width: number; readonly height: number }
): Rect | null {
  const first = lines[0]
  const last = lines.at(-1)
  if (!first || !last) {
    return null
  }
  const { width, height } = SELECTION_CHIP
  const right = last.left + last.width + GAP
  if (right + width + GAP <= view.width) {
    const top = last.top + (last.height - height) / 2
    return { left: right, top: clamp(top, GAP, view.height - height - GAP), width, height }
  }
  const above = first.top - height - GAP
  const top = above >= GAP ? above : last.top + last.height + GAP
  const left = clamp(first.left, GAP, view.width - width - GAP)
  return { left, top: clamp(top, GAP, view.height - height - GAP), width, height }
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), Math.max(min, max))
