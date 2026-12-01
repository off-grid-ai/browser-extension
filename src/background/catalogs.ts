// Hands a page's content script the strings of one language (see shared/i18n/catalog-request).
// The build puts each catalog at i18n/<code>.json next to this worker. A shell over fetch.

import browser from 'webextension-polyfill'
import type { Strings } from '@offgrid/i18n'

const loaded = new Map<string, Promise<Strings | null>>()

/** The strings for a shipped locale code, or null when its file cannot be read. */
export function catalogFor(code: string): Promise<Strings | null> {
  let strings = loaded.get(code)
  if (!strings) {
    strings = fetch(browser.runtime.getURL(`i18n/${code}.json`))
      .then((r) => (r.ok ? (r.json() as Promise<Strings>) : null))
      .catch(() => null)
    loaded.set(code, strings)
  }
  return strings
}
