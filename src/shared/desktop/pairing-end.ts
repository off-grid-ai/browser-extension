// How a pairing that did not finish ended, from the desktop's answer, and the one line that
// says so with the next step. Pure. The desktop answers 403 declined, 409 busy (its dialog is
// already open for another request), 429 rate_limited (30 s after a decline) and, once it
// tells a timeout from a decline, `timeout`.

import { msg, translate } from '@offgrid/i18n'
import { explainFailure } from '@offgrid/failures'

export type PairingEnd = 'declined' | 'failed' | 'busy' | 'rate_limited' | 'timeout'

const BY_STATUS: Record<number, PairingEnd> = {
  403: 'declined',
  408: 'timeout',
  409: 'busy',
  429: 'rate_limited'
}

const NAMED = new Set<string>(['declined', 'busy', 'rate_limited', 'timeout'])

/** The desktop's own word for it wins; an older desktop is read by its status. */
export function pairingEnd(status: number, error: unknown): PairingEnd {
  if (typeof error === 'string' && NAMED.has(error)) {
    return error as PairingEnd
  }
  return BY_STATUS[status] ?? 'failed'
}

/** The reasons the shared failure table words, by the name it knows them. */
const SHARED_REASON: Partial<Record<PairingEnd, string>> = {
  busy: 'pairing_busy',
  rate_limited: 'rate_limited',
  timeout: 'pairing_timeout'
}

/** Endings only this pairing has: the person said no, or the answer could not be read. */
const OWN_LINE: Record<'declined' | 'failed', string> = {
  declined: msg('Pairing was declined in Off Grid AI Desktop.'),
  failed: msg('Pairing did not finish. Try again.')
}

/** One line for the ending. Shared reasons read the same here as on every other product. */
export function pairingEndLine(end: PairingEnd): string {
  const reason = SHARED_REASON[end]
  return reason ? explainFailure(reason).line : translate(OWN_LINE[end as 'declined' | 'failed'])
}
