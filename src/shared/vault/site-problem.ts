// Why the vault cannot fill the page the person is on, in one line, so "On this site" and
// Fill never just go missing. Pure: the worker supplies what its scan of the tab found.

import { msg } from '@offgrid/i18n'

export interface SiteProblem {
  readonly text: string
  /** Granting site access is the fix: the surface offers it in the same place. */
  readonly needsAccess?: true
}

export const NOT_HTTPS_COPY = msg('This page is not HTTPS, so logins are not filled here.')

export type SiteScan =
  | { readonly ok: false; readonly reason: string; readonly needsAccess?: true }
  | { readonly ok: true; readonly origin: string | null }

export function siteProblem(scan: SiteScan): SiteProblem | null {
  if (!scan.ok) {
    return scan.needsAccess ? { text: scan.reason, needsAccess: true } : { text: scan.reason }
  }
  return scan.origin ? null : { text: NOT_HTTPS_COPY }
}
