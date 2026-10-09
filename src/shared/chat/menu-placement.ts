// Where a message's "..." menu opens, so it is never cut off by the chat's scroll area: down
// when it fits below the button, otherwise up; from the button's right edge for the user's own
// right-aligned messages, so it does not run off the panel's side. Pure; the panel measures.

/** One menu row, and the menu's padding and border, in px. */
const ROW_PX = 36
const FRAME_PX = 12

export type MenuPlacement = 'below' | 'up' | 'belowEnd' | 'upEnd'

export function menuPlacement(o: {
  /** Pixels between the button's bottom and the scroll area's bottom. */
  readonly spaceBelow: number
  readonly items: number
  readonly alignEnd: boolean
}): MenuPlacement {
  const fits = o.spaceBelow >= o.items * ROW_PX + FRAME_PX
  if (o.alignEnd) {
    return fits ? 'belowEnd' : 'upEnd'
  }
  return fits ? 'below' : 'up'
}
