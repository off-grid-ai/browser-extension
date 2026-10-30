// The local check the content script runs as the person types: `@offgrid/writing`'s incremental
// checker in live mode (rules and SymSpell spelling over its bundled 82k-word list), with no
// network and no DOM. It rechecks only the lines that changed. Pure.
//
// `WritingEngine` is the seam the content script depends on; the person's own words (the
// desktop's dictionary, and words added from the card) are its dictionary.

import { createChecker, createDictionaryProvider } from '@offgrid/writing'
import { fromEngine, type Issue } from './issue'

export interface WritingEngine {
  /** Sync and model-free: safe on every keystroke. Spelling joins once `ready` resolves. */
  check(text: string): Issue[]
  /** Resolves when the word list is loaded; check again then. */
  ready(): Promise<void>
  /** Replace the person's words (from the desktop). */
  setWords(words: Iterable<string>): void
  /** A word added from the card, or taken back with Undo. */
  teach(word: string, known: boolean): void
}

export function createLiveEngine(): WritingEngine {
  const words = createDictionaryProvider()
  const checker = createChecker({ mode: 'live', dictionary: words })
  return {
    check: (text) => checker.check(text).map(fromEngine),
    ready: () => checker.ready(),
    setWords: (list) => words.replace(list),
    teach: (word, known) => (known ? words.add(word) : words.remove(word))
  }
}
