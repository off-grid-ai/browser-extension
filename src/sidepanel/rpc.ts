// The panel's one way to ask the worker for something. A shell, excluded from coverage:
// the request shapes and their validation are shared/messaging/contracts.ts.

import browser from 'webextension-polyfill'
import { envelope, type Request } from '@shared/messaging/contracts'

/** Send a request and unwrap the reply. Null when the worker is unreachable. */
export async function rpc<T>(request: Request): Promise<T | null> {
  try {
    const reply = await browser.runtime.sendMessage(envelope(request))
    return ((reply as { payload?: T } | undefined)?.payload ?? null) as T | null
  } catch {
    return null
  }
}
