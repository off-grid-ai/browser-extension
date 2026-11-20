// Why reading or acting on a tab failed, in words that point at the fix.
//
// Three different situations used to share one message ("No permission. Click the toolbar
// icon"): a page no extension may touch (brave://, chrome://), a page we were not given
// access to, and a page that did not answer. Each has a different fix, so each gets its own.

import { explainFailure } from '@offgrid/failures'

export type TabFailureKind = 'browser-page' | 'needs-access' | 'reload' | 'other'

export interface TabFailure {
  readonly kind: TabFailureKind
  readonly message: string
}

/** Pages no extension can script or capture, in any Chromium browser or Firefox. */
const BROWSER_PAGE =
  /^(chrome|chrome-untrusted|chrome-search|edge|brave|opera|vivaldi|arc|about|moz-extension|chrome-extension|view-source|devtools|resource):/i

/** Web stores block every extension by policy, whatever it was granted. */
const STORE =
  /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|addons\.mozilla\.org)/i

export function isBrowserPage(url: string | undefined): boolean {
  return Boolean(url && (BROWSER_PAGE.test(url) || STORE.test(url)))
}

export function browserPageFailure(): TabFailure {
  return {
    kind: 'browser-page',
    message: 'This is a browser page. Extensions cannot read it; switch to a website.'
  }
}

/** Classify an injection or capture error. `url` is the tab's URL when we can see it. */
export function classifyTabFailure(url: string | undefined, error: unknown): TabFailure {
  if (isBrowserPage(url)) {
    return browserPageFailure()
  }
  const message = error instanceof Error ? error.message : String(error)
  if (/cannot access|permission|host permission|cannot be scripted|missing host/i.test(message)) {
    return {
      kind: 'needs-access',
      message: 'Off Grid AI needs access to websites to read this page.'
    }
  }
  if (
    /receiving end does not exist|could not establish connection|frame was removed/i.test(message)
  ) {
    return { kind: 'reload', message: 'The page did not respond. Reload the tab and try again.' }
  }
  // Ours (a bundling problem, a thrown extraction error, a CSP block). A reason the shared
  // table knows gets its line; raw engine text never reaches the panel.
  const known = explainFailure(error)
  return {
    kind: 'other',
    message:
      known.code === 'unknown'
        ? 'Could not read this page. Reload the tab and try again.'
        : known.line
  }
}
