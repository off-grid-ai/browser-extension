import { describe, expect, it } from 'vitest'
import { createTabOffer, START_TAB_TTL_MS } from './start-tab'

describe('tab offer', () => {
  it('hands the offered tab over once', () => {
    const offer = createTabOffer(() => 0)
    expect(offer.take(9)).toBe(false)
    offer.offer(9)
    expect(offer.take(9)).toBe(true)
    expect(offer.take(9)).toBe(false)
  })

  it("keeps each chat's offer: a second task never takes the first one's tab", () => {
    // Review finding: one stored offer, so a second run replaced the first.
    const offer = createTabOffer(() => 0)
    offer.offer(9)
    offer.offer(12)
    expect(offer.take(12)).toBe(true)
    expect(offer.take(9)).toBe(true)
    expect(offer.take(5)).toBe(false)
  })

  it('lapses after a minute, so it never reaches a later task', () => {
    let t = 0
    const offer = createTabOffer(() => t)
    offer.offer(9)
    t = START_TAB_TTL_MS + 1
    expect(offer.take(9)).toBe(false)
  })
})
