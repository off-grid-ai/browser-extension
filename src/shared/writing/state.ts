// Whether Scribe may run for a page, from the per-site switch and what the desktop link reports.
// Pure: the worker reads the switch and the link, this decides.

import type { LinkState } from '../desktop/link'
import type { ScribeState } from './contracts'

export interface StateInput {
  /** The person turned Scribe off on this site. */
  readonly off: boolean
  /** The desktop link's state; null when asking it failed. */
  readonly link: LinkState | null
  readonly allSites: boolean
}

export function scribeStateFor({ off, link, allSites }: StateInput): ScribeState {
  if (off) {
    return { state: 'off' }
  }
  if (!link || link.mode === 'unavailable') {
    // Definitive while away means no pairing was ever made, so opening the app is not enough.
    return { state: 'away', reason: link?.definitive ? 'not_paired' : 'offline' }
  }
  if (!link.paired) {
    return { state: 'away', reason: 'not_paired' }
  }
  // The desktop answers Scribe only with Pro on (features.writing); else it says pro_required.
  return link.features?.writing
    ? { state: 'on', allSites }
    : { state: 'away', reason: 'pro_required' }
}
