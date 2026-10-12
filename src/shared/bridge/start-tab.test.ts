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

  it('an offer the desktop never answered lapses after a minute', () => {
    let t = 0
    const offer = createTabOffer(() => t)
    offer.offer(9)
    t = START_TAB_TTL_MS + 1
    expect(offer.take(9)).toBe(false)
    expect(offer.take(9, 'task-late')).toBe(false)
  })

  it('a task adopts its tab after more than a minute of queueing and planning', () => {
    let t = 0
    const offer = createTabOffer(() => t)
    offer.offer(9).bind('task-a')
    t = 10 * START_TAB_TTL_MS
    expect(offer.take(9, 'task-a')).toBe(true)
    expect(offer.take(9, 'task-a')).toBe(false)
  })

  it('two tasks on the same tab each adopt it, and only their own offer', () => {
    let t = 0
    const offer = createTabOffer(() => t)
    offer.offer(9).bind('task-a')
    offer.offer(9).bind('task-b')
    t = 5 * START_TAB_TTL_MS
    expect(offer.take(9, 'task-c')).toBe(false)
    expect(offer.take(12, 'task-a')).toBe(false)
    expect(offer.take(9, 'task-b')).toBe(true)
    expect(offer.take(9, 'task-a')).toBe(true)
  })

  it('an adopt that arrives before the task id came back takes a waiting offer for that tab', () => {
    const offer = createTabOffer(() => 0)
    const first = offer.offer(9)
    offer.offer(9).bind('task-b')
    expect(offer.take(9, 'task-a')).toBe(true)
    first.bind('task-a')
    expect(offer.take(9, 'task-a')).toBe(false)
    expect(offer.take(9, 'task-b')).toBe(true)
  })

  it('a task that ended or was stopped can no longer adopt', () => {
    const offer = createTabOffer(() => 0)
    const handle = offer.offer(9)
    handle.bind('task-a')
    handle.release()
    expect(offer.take(9, 'task-a')).toBe(false)
    expect(offer.take(9)).toBe(false)
  })
})

it('keeps a pending offer across view detach until adoption, release or expiry', () => {
  let now = 0
  const offers = createTabOffer(() => now)
  expect(offers.pending()).toBe(false)
  const first = offers.offer(9)
  expect(offers.pending()).toBe(true)
  first.release()
  expect(offers.pending()).toBe(false)
  offers.offer(9)
  now = START_TAB_TTL_MS + 1
  expect(offers.pending()).toBe(false)
  offers.offer(9).bind('task')
  now += START_TAB_TTL_MS + 1
  expect(offers.pending()).toBe(true)
  offers.take(9, 'task')
  expect(offers.pending()).toBe(false)
})
