// A prompt queued by the right-click menu ("Ask about this selection", "Summarize this page").
// The panel takes it as soon as it opens, whatever screen shows (pairing, offline, chat), and
// holds it until the chat can send it or the person dismisses it. While it waits, the chat says
// so with the reason and the step. A shell; the rules are shared/shortcuts.ts.

import { useEffect, useSyncExternalStore } from 'react'
import browser from 'webextension-polyfill'
import {
  PENDING_PROMPT_KEY,
  pendingNotice,
  readPendingPrompt,
  type PendingBlock,
  type PendingPrompt
} from '@shared/shortcuts'
import type { Notice } from './Banner'

let held: PendingPrompt | null = null
const watchers = new Set<() => void>()
const hold = (prompt: PendingPrompt | null): void => {
  held = prompt
  watchers.forEach((notify) => notify())
}
const subscribe = (notify: () => void): (() => void) => {
  watchers.add(notify)
  return () => watchers.delete(notify)
}

async function take(): Promise<void> {
  const stored = await browser.storage.session.get(PENDING_PROMPT_KEY).catch(() => ({}))
  const prompt = readPendingPrompt(
    (stored as Record<string, unknown>)[PENDING_PROMPT_KEY],
    Date.now()
  )
  if (prompt) {
    await browser.storage.session.remove(PENDING_PROMPT_KEY)
    hold(prompt)
  }
}

/** Mounted once by the panel, on every screen: a prompt that arrives is taken and kept. */
export function usePendingPromptIntake(): void {
  useEffect(() => {
    void take()
    const onChange = (changes: Record<string, browser.Storage.StorageChange>) => {
      if (changes[PENDING_PROMPT_KEY]?.newValue) {
        void take()
      }
    }
    browser.storage.session.onChanged.addListener(onChange)
    return () => browser.storage.session.onChanged.removeListener(onChange)
  }, [])
}

/**
 * In the chat: sends the held prompt once nothing blocks it. Until then, the notice that says
 * what waits and why, with the step (`steps`) and a dismiss that drops the prompt.
 */
export function usePendingPrompt(
  block: PendingBlock | null,
  send: (p: PendingPrompt) => void,
  steps: { readonly models: () => void; readonly retry: () => void }
): { readonly notice: Notice; dismiss(): void } | null {
  const prompt = useSyncExternalStore(subscribe, () => held)
  useEffect(() => {
    if (prompt && !block) {
      hold(null)
      send(prompt)
    }
  }, [prompt, block, send])
  if (!prompt || !block) {
    return null
  }
  const { text, step } = pendingNotice(prompt, block)
  const label = step === 'models' ? 'Choose a model' : 'Retry'
  return {
    notice: { text, ...(step ? { action: { label, run: steps[step] } } : {}) },
    dismiss: () => hold(null)
  }
}
