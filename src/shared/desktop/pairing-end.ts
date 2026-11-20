// How a pairing that did not finish ended, from the desktop's answer, and the one line that
// says so with the next step. Pure. The desktop answers 403 declined, 409 busy (its dialog is
// already open for another request), 429 rate_limited (30 s after a decline) and, once it
// tells a timeout from a decline, `timeout`.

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

export const PAIRING_END_COPY: Record<PairingEnd, string> = {
  declined: 'Pairing was declined in Off Grid AI Desktop.',
  failed: 'Pairing did not finish. Try again.',
  busy: 'Off Grid AI Desktop has a pairing dialog open. Answer it there, then try again.',
  rate_limited: 'Wait 30 seconds, then try again.',
  timeout: 'Off Grid AI Desktop did not get an answer. Try again.'
}
