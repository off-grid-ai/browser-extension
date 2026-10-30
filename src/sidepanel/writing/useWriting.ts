// The writing review's calls to the worker. A shell, excluded from coverage: the request shapes
// are shared/writing/panel-contracts.ts, the answers shared/writing/desktop-calls.ts.

import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import type { WritingPanelRequest } from '@shared/writing/panel-contracts'

/** Send one writing request and unwrap the reply. Null when the worker is unreachable. */
export async function writingCall<T>(request: WritingPanelRequest): Promise<T | null> {
  try {
    const reply = await browser.runtime.sendMessage(envelope(request))
    return ((reply as { payload?: T } | undefined)?.payload ?? null) as T | null
  } catch {
    return null
  }
}
