import { describe, expect, it } from 'vitest'
import { PAIRING_END_COPY, pairingEnd } from './pairing-end'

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

  it('has one line with a next step for every ending', () => {
    for (const line of Object.values(PAIRING_END_COPY)) {
      expect(line).toMatch(/\.$/)
      expect(line).not.toMatch(/\n/)
    }
    expect(PAIRING_END_COPY.busy).toMatch(/Answer it there/)
    expect(PAIRING_END_COPY.rate_limited).toMatch(/30 seconds/)
  })
})
