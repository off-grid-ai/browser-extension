// When Scribe checks: the local engine after a short pause in typing, the grammar model only on
// finished sentences after a longer one, and nothing while an IME is composing. Pure.

/** Local rules and spelling run this long after the last keystroke. */
export const LOCAL_PAUSE_MS = 250
/** The grammar model waits longer: it costs a round trip to the desktop. */
export const GRAMMAR_PAUSE_MS = 900

const SENTENCE_END = /[.!?]["')\]]*(?=\s|$)|\n/g

/**
 * The text up to the end of the last finished sentence: what the grammar model sees. A half-typed
 * sentence is not sent, so its marks do not flicker while the person is still writing it.
 */
export function finishedText(text: string): string {
  let end = 0
  for (const m of text.matchAll(SENTENCE_END)) {
    end = m.index + m[0].length
  }
  return text.slice(0, end)
}

/** Whether the grammar model has anything new to look at since `lastSent`. */
export function grammarDue(text: string, lastSent: string): string | null {
  const finished = finishedText(text).trimEnd()
  return finished.length > 0 && finished !== lastSent ? finished : null
}
