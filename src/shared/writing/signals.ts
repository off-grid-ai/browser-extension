// The review's writing-standard signals (shared's ReviewSignals, read by its parseReviewSignals)
// as the ui-library's ReviewPanel lists them: the you:we meter, "So what?" claims and walls of
// text with their one-tap "Make a list". Pure.

import type { ReviewSignals, SoWhatFinding, WallOfTextFinding, YouWeRatio } from '@offgrid/writing'
import type { SoWhatItem, WallOfTextItem, YouWeCount } from '@offgrid/operator-ui/scribe'

export type Signals = ReviewSignals
export { NO_SIGNALS, parseReviewSignals } from '@offgrid/writing'

/** A part of the text, by offsets. */
export interface Span {
  readonly start: number
  readonly end: number
}

export const spanOf = ([start, end]: readonly [number, number]): Span => ({ start, end })

/** The meter as the review panel draws it. */
export const youWeCount = (r: YouWeRatio): YouWeCount => ({
  you: r.you,
  we: r.we,
  target: r.target
})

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
export function wallItem(text: string, w: WallOfTextFinding, index: number): WallOfTextItem {
  const why =
    w.reason === 'inline-list' && w.items
      ? `Inline list of ${w.items} items`
      : `Long paragraph, ${w.words} words`
  return { id: `wall:${index}:${w.span[0]}`, excerpt: excerptOf(text, spanOf(w.span)), why }
}

/** A "So what?" claim as the review panel lists it. */
export function soWhatItem(s: SoWhatFinding, index: number): SoWhatItem {
  return {
    id: `sowhat:${index}:${s.span[0]}`,
    claim: s.claim,
    why: s.why,
    ...(s.rewrite ? { rewrite: s.rewrite } : {})
  }
}
