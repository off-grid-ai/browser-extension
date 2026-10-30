// The extension's one live checker: `@offgrid/writing` in live mode, in the worker, so the word
// list and its suggestion index (~22 MB once a word is misspelt) exist once, not once per tab.
// Every page's Scribe sends its box's text here after a pause in typing; nothing leaves the
// extension. A shell, excluded from coverage: the engine is shared/writing/engine.ts.

import browser from 'webextension-polyfill'
import { setEnglishDictionarySource } from '@offgrid/writing'
import { WORD_LIST_PATH } from '@shared/writing/contracts'
import { createLiveEngine, type WritingEngine } from '@shared/writing/engine'
import type { Issue } from '@shared/writing/issue'

// The list ships as a file inside the extension, never web-accessible, so no page can read it.
setEnglishDictionarySource(() =>
  fetch(browser.runtime.getURL(WORD_LIST_PATH)).then((r) => r.text())
)

let engine: WritingEngine | null = null

/** Made on the first check; built again if the browser stopped the worker in between. */
export function liveEngine(): WritingEngine {
  engine ??= createLiveEngine()
  return engine
}

/** Rules and spelling for one box's text. Waits for the word list the first time only. */
export async function liveCheck(text: string): Promise<Issue[]> {
  const e = liveEngine()
  await e.ready().catch(() => undefined)
  return e.check(text)
}
