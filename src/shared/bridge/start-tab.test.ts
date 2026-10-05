import { describe, expect, it } from 'vitest'
import { createTabOffer, START_TAB_TTL_MS } from './start-tab'

describe('tab offer', () => {
  it('hands the offered tab over once', () => {
    const offer = createTabOffer(() => 0)
    expect(offer.take()).toBeNull()
    offer.offer(9)
    expect(offer.take()).toBe(9)
    expect(offer.take()).toBeNull()
  })

  it('lapses after a minute, so it never reaches a later task', () => {
    let t = 0
    const offer = createTabOffer(() => t)
    offer.offer(9)
    t = START_TAB_TTL_MS + 1
    expect(offer.take()).toBeNull()
  })
})
