import { describe, expect, it } from 'vitest'
import { UNLOCK_POLL_MS, UNLOCK_WAIT_MS, waitForUnlock } from './wait-unlock'

function deps(gates: string[], stopAfter = Infinity) {
  let clock = 0
  let asked = 0
  return {
    asked: () => asked,
    clock: () => clock,
    d: {
      gate: async () => {
        asked++
        return gates.length > 1 ? (gates.shift() ?? 'locked') : (gates[0] ?? 'locked')
      },
      sleep: async (ms: number) => void (clock += ms),
      stopped: () => asked >= stopAfter,
      now: () => clock
    }
  }
}

describe('waitForUnlock', () => {
  it('keeps asking while the user unlocks in the desktop, then reports it', async () => {
    // Reported: after unlocking in the desktop, the panel still said locked until Unlock was
    // pressed again.
    const h = deps(['locked', 'locked', 'unlocked'])
    expect(await waitForUnlock(h.d)).toBe(true)
    expect(h.asked()).toBe(3)
    expect(h.clock()).toBe(2 * UNLOCK_POLL_MS)
  })

  it('stops when the panel goes away, and gives up after the limit', async () => {
    expect(await waitForUnlock(deps(['locked'], 2).d)).toBe(false)
    const slow = deps(['locked'])
    expect(await waitForUnlock(slow.d)).toBe(false)
    expect(slow.clock()).toBe(UNLOCK_WAIT_MS)
  })
})
