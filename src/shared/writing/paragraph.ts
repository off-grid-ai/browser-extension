// Where the Improve chip sits by its paragraph. Which paragraph, whether it is worth a rewrite and
// the text around it are @offgrid/writing's (paragraphAt, contextAround). Pure.

import type { Rect } from './geometry'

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
