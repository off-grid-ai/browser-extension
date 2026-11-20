import { describe, expect, it } from 'vitest'
import { explainFailure } from '@offgrid/failures'
import { pairingEnd, pairingEndLine } from './pairing-end'

describe('pairingEnd', () => {
  it('reads how the desktop ended it from its status', () => {
    expect(pairingEnd(403, 'declined')).toBe('declined')
    expect(pairingEnd(409, 'busy')).toBe('busy')
    expect(pairingEnd(429, 'rate_limited')).toBe('rate_limited')
    expect(pairingEnd(408, undefined)).toBe('timeout')
  })

  it("lets the desktop's own word win, so a timeout is not read as a decline", () => {
    expect(pairingEnd(403, 'timeout')).toBe('timeout')
  })

  it('calls anything else a failure', () => {
    expect(pairingEnd(500, 'boom')).toBe('failed')
    expect(pairingEnd(200, { deviceId: 1 })).toBe('failed')
  })

  it("has one line for every ending, the shared table's where it knows the reason", () => {
    const ends = ['declined', 'failed', 'busy', 'rate_limited', 'timeout'] as const
    for (const end of ends) {
      expect(pairingEndLine(end)).toMatch(/\.$/)
      expect(pairingEndLine(end)).not.toBe('That did not work.')
    }
    expect(pairingEndLine('busy')).toBe(explainFailure('pairing_busy').line)
    expect(pairingEndLine('rate_limited')).toMatch(/30 seconds/)
    expect(pairingEndLine('timeout')).toBe(explainFailure('pairing_timeout').line)
    expect(pairingEndLine('declined')).toBe('Pairing was declined in Off Grid AI Desktop.')
  })
})
