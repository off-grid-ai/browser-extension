// Pick up a prompt queued by the right-click menu ("Ask about this selection", "Summarize
// this page") and send it once the panel is ready. A shell; the rules are shared/shortcuts.ts.

import { useEffect } from 'react'
import browser from 'webextension-polyfill'
import { PENDING_PROMPT_KEY, readPendingPrompt, type PendingPrompt } from '@shared/shortcuts'

export function usePendingPrompt(ready: boolean, send: (p: PendingPrompt) => void): void {
  useEffect(() => {
    if (!ready) {
      return undefined
    }
    const take = async () => {
      const stored = await browser.storage.session.get(PENDING_PROMPT_KEY).catch(() => ({}))
      const prompt = readPendingPrompt(
        (stored as Record<string, unknown>)[PENDING_PROMPT_KEY],
        Date.now()
      )
      if (prompt) {
        await browser.storage.session.remove(PENDING_PROMPT_KEY)
        send(prompt)
      }
    }
    void take()
    const onChange = (changes: Record<string, browser.Storage.StorageChange>) => {
      if (changes[PENDING_PROMPT_KEY]?.newValue) {
        void take()
      }
    }
    browser.storage.session.onChanged.addListener(onChange)
    return () => browser.storage.session.onChanged.removeListener(onChange)
  }, [ready, send])
}
