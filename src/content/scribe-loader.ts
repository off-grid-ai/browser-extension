// Scribe's bundle (the 82k-word list, the engine and its React UI) is too big to run in every
// frame of every page. This small watcher stays in the content script: the first time a box
// Scribe checks gets focus here, it asks the worker to inject `scribe.js` into this frame. A
// shell, excluded from coverage: which boxes count is shared/writing/fields.ts, tested.

import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import { isCanvasEditor, scribeField } from '@shared/writing/fields'

export function watchForScribe(): void {
  // Google Docs draws text on a canvas: rewrite from the right-click menu and the panel only.
  if (isCanvasEditor(location.href)) {
    return
  }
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
