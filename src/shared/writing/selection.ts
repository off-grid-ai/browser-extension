// The selection chip: when the person selects text in a box Scribe checks, Scribe's actions show
// by the selection, one tap away. Which selections earn the chip (the ui-library places it). Pure.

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
