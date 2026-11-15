// "View saved logins for this site" from the in-field menu, and "Review all" from Scribe's card:
// the worker leaves the panel a note to open a screen, then opens the panel. The panel takes
// the note once. Pure.

import { readWritingRoute, type WritingRoute } from '../writing/review-route'

export const PANEL_ROUTE_KEY = 'offgrid.panel-route.v1'
export const PANEL_ROUTE_TTL_MS = 60_000

export interface VaultRoute {
  readonly view: 'vault'
  /** What the vault list is searched for: the site's host name. */
  readonly query: string
  readonly at: number
}

export type PanelRoute = VaultRoute | WritingRoute

export function vaultRouteFor(origin: string, now: number): VaultRoute {
  let query = ''
  try {
    query = new URL(origin).hostname
  } catch {
    // An origin the worker took from the browser always parses; nothing to search otherwise.
  }
  return { view: 'vault', query, at: now }
}

export function readPanelRoute(raw: unknown, now: number): PanelRoute | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const r = raw as Record<string, unknown>
  if (r.view === 'writing') {
    return readWritingRoute(r, now, PANEL_ROUTE_TTL_MS)
  }
  if (r.view !== 'vault' || typeof r.query !== 'string' || typeof r.at !== 'number') {
    return null
  }
  return now - r.at <= PANEL_ROUTE_TTL_MS && r.at <= now
    ? { view: 'vault', query: r.query.slice(0, 253), at: r.at }
    : null
}
