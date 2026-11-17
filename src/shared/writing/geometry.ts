// Where Scribe draws on the page: underlines clipped to the box, the badge in its corner, the
// card beside the word without covering the caret line. Pure, so it is tested without a page.

import type { Rect } from '../inline/view-model'

export type { Rect }

export const BADGE = 22
const INSET = 6
const GAP = 6

/** The part of `r` inside `clip`, or null when none of it is. */
export function clipRect(r: Rect, clip: Rect): Rect | null {
  const left = Math.max(r.left, clip.left)
  const top = Math.max(r.top, clip.top)
  const right = Math.min(r.left + r.width, clip.left + clip.width)
  const bottom = Math.min(r.top + r.height, clip.top + clip.height)
  return right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top }
    : null
}

/** The badge sits in the field's bottom-right corner; null when the field is too small for it. */
export function badgeRect(field: Rect, width = BADGE): Rect | null {
  if (field.width < width + INSET * 4 || field.height < BADGE - 4) {
    return null
  }
  const top =
    field.height >= BADGE * 2
      ? field.top + field.height - BADGE - INSET
      : field.top + (field.height - BADGE) / 2
  return { left: field.left + field.width - width - INSET, top, width, height: BADGE }
}

/** True when the point is on one of the rects, with a little slack for a thin underline. */
export function hits(
  rects: readonly Rect[],
  { x, y }: { readonly x: number; readonly y: number },
  slack = 2
): boolean {
  return rects.some(
    (r) =>
      x >= r.left - slack &&
      x <= r.left + r.width + slack &&
      y >= r.top - slack &&
      y <= r.top + r.height + slack
  )
}

interface Placement {
  readonly view: { readonly width: number; readonly height: number }
  /**
   * Where the card goes when both fit. `above` keeps the line being fixed, and the lines under it,
   * in view (the issue card); `below` hangs under its paragraph (the inline rewrite picker).
   */
  readonly prefer: 'above' | 'below'
}

/** The card beside its anchor: on the preferred side when it fits, else the other, inside the view. */
export function cardRect(
  anchor: Rect,
  size: { width: number; height: number },
  { view, prefer }: Placement
): Rect {
  const above = anchor.top - size.height - GAP
  const below = anchor.top + anchor.height + GAP
  const fitsAbove = above >= GAP
  const fitsBelow = below + size.height <= view.height
  const side =
    (prefer === 'above' && fitsAbove) || (prefer === 'below' && !fitsBelow && fitsAbove)
      ? above
      : below
  // Room on neither side (a tall box): it stays whole in the window, over the box, never cut off.
  const top = fitsAbove || fitsBelow ? side : Math.max(GAP, view.height - size.height - GAP)
  const left = Math.min(Math.max(GAP, anchor.left), Math.max(GAP, view.width - size.width - GAP))
  return { left, top, width: size.width, height: size.height }
}

/**
 * Where a fixed element goes so its right edge sits on `at`'s right edge, however wide it draws:
 * the badge, and the Improve chip, which is an icon until it says more and then grows leftward
 * instead of over the text.
 */
export function anchorRight(at: Rect, viewportWidth: number): { right: number; top: number } {
  return { right: viewportWidth - at.left - at.width, top: at.top }
}

/** A rect's centre in viewport px: where a floating card about that word grows from. */
export function centreOf(r: Rect): { x: number; y: number } {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}
