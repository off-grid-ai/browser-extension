// Scribe's bundle (the 82k-word list, the engine and its React UI) is too big to run in every
// frame of every page. This small watcher stays in the content script: the first time a box
// Scribe checks gets focus here, it asks the worker to inject `scribe.js` into this frame. A
// shell, excluded from coverage: which boxes count is shared/writing/fields.ts, tested.

import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import { isCanvasEditor, scribeField } from '@shared/writing/fields'

/** Shared with Scribe's bundle: both scripts run in this extension's one isolated world. */
const KEYS_HOOK = '__offgridScribeKeys'
type KeyHook = (e: KeyboardEvent) => void
const world = globalThis as unknown as Record<string, KeyHook | undefined>

/** Scribe's bundle hands its key handler here once it runs. */
export function setScribeKeys(hook: KeyHook): void {
  world[KEYS_HOOK] = hook
}

/**
 * Listen for keys at the window from document_start, before the page registers its own, so a key
 * Scribe uses (Tab on a card, Cmd+Z on its fix) can be kept from the page. Scribe's bundle loads
 * later; until then this does nothing.
 */
function listenForKeys(): void {
  window.addEventListener('keydown', (e) => world[KEYS_HOOK]?.(e), true)
}

export function watchForScribe(): void {
  // Google Docs draws text on a canvas: rewrite from the right-click menu and the panel only.
  if (isCanvasEditor(location.href)) {
    return
  }
  listenForKeys()
  const load = (target: EventTarget | null) => {
    if (!scribeField(target as Element | null)) {
      return
    }
    document.removeEventListener('focusin', onFocus, true)
    void browser.runtime.sendMessage(envelope({ type: 'scribe.load' })).catch(() => undefined)
  }
  const onFocus = (e: FocusEvent) => load(e.target)
  document.addEventListener('focusin', onFocus, true)
  // Injected after load (no all-sites access): the person may already be in a box.
  load(document.activeElement)
}
