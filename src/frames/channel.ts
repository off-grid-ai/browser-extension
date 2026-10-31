// What our framed pages (src/offer, src/picker) share: the ticket from their URL, requests to
// the worker, and the two messages they may post to the content script around them. A shell,
// excluded from coverage: the message vocabulary is shared/inline/frame-message.ts.

import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import type { FrameMessage } from '@shared/inline/frame-message'

export const ticket = location.hash.slice(1)

export async function ask<T>(
  payload: { readonly type: string } & Record<string, unknown>
): Promise<T | null> {
  try {
    const reply = (await browser.runtime.sendMessage(envelope({ ...payload, ticket }))) as
      { payload?: T } | undefined
    return reply?.payload ?? null
  } catch {
    return null
  }
}

// The page can see these: only the height and "done" ever leave a frame.
export const tell = (m: FrameMessage) => window.parent.postMessage(m, '*')

/** Report the frame's height to the content script whenever `el` changes size. */
export function reportHeight(el: HTMLElement): void {
  new ResizeObserver(() => tell({ offgridFrame: 'size', height: el.offsetHeight })).observe(el)
}
