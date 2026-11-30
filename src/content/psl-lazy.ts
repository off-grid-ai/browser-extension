// The content script's stand-in for shared/autofill/psl.ts: the same lookups, from psl.js once the
// worker has injected it into this frame. `loadPsl()` runs before every fill here. Without the
// list a lookup throws, so the fill gate refuses: it never treats an unknown site as safe.

import browser from 'webextension-polyfill'
import type { getDomain as GetDomain, parse as Parse } from 'tldts'
import { envelope } from '@shared/messaging/contracts'
import { PSL_GLOBAL } from './psl-global'

interface Psl {
  readonly getDomain: typeof GetDomain
  readonly parse: typeof Parse
}

const world = globalThis as unknown as Record<string, Psl | undefined>

function psl(): Psl {
  const loaded = world[PSL_GLOBAL]
  if (!loaded) {
    throw new Error('public suffix list not loaded')
  }
  return loaded
}

export const getDomain: typeof GetDomain = (...args) => psl().getDomain(...args)
export const parse: typeof Parse = (...args) => psl().parse(...args)

/** Ask the worker for psl.js in this frame, once. Resolves either way; a lookup then says. */
export async function loadPsl(): Promise<void> {
  if (!world[PSL_GLOBAL]) {
    await browser.runtime.sendMessage(envelope({ type: 'inline.psl' })).catch(() => undefined)
  }
}
