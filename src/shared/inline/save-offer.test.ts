import { describe, expect, it } from 'vitest'
import {
  MAX_SECRET_CHARS,
  offerFor,
  offerForAnswer,
  SAVE_OFFER_TTL_MS,
  SaveOffers,
  shouldOfferSave
} from './save-offer'

const SITE = 'https://shop.test'
const login = (over = {}) => ({
  origin: SITE,
  username: 'sam@offgrid.test',
  password: 'Gen3rated!pass',
  at: 1000,
  ...over
})

describe('shouldOfferSave', () => {
  it('offers a typed login as well as a generated one', () => {
    expect(shouldOfferSave({ password: 'typed-by-the-user' })).toBe(true)
  })

  it('offers nothing for a submit without a password', () => {
    expect(shouldOfferSave({ password: '' })).toBe(false)
    expect(shouldOfferSave(null)).toBe(false)
  })
})

describe('offerFor', () => {
  it('follows Desktop: no offer for a saved login, an update for a changed one', () => {
    expect(offerFor('saved')).toBeNull()
    expect(offerFor('changed')).toEqual({ update: true })
    expect(offerFor('new')).toEqual({ update: false })
  })

  it('offers to save when Desktop cannot check, such as a locked vault', () => {
    expect(offerFor(undefined)).toEqual({ update: false })
  })
  it("offers only on Desktop's answer: its status, or a locked vault that saving unlocks", () => {
    expect(offerForAnswer({ id: '1', type: 'loginStatus', status: 'new' })).toEqual({
      update: false
    })
    expect(offerForAnswer({ id: '2', type: 'loginStatus', status: 'saved' })).toBeNull()
    expect(offerForAnswer({ id: '3', type: 'denied', reason: 'locked' })).toEqual({
      update: false
    })
  })

  it('offers nothing when Desktop is not reachable, not paired, without Pro or failing', () => {
    expect(offerForAnswer({ id: '1', type: 'denied', reason: 'desktop_unavailable' })).toBeNull()
    expect(offerForAnswer({ id: '2', type: 'denied', reason: 'not_paired' })).toBeNull()
    expect(offerForAnswer({ id: '3', type: 'denied', reason: 'pro_required' })).toBeNull()
    expect(offerForAnswer({ id: '4', type: 'error', message: 'failed' })).toBeNull()
    expect(offerForAnswer(null)).toBeNull()
  })
})

describe('SaveOffers', () => {
  it('shows the site, username and password so the user can check them before saving', () => {
    const offers = new SaveOffers()
    offers.hold(1, login())
    expect(offers.peek(1, SITE, 2000)).toEqual({
      site: 'shop.test',
      username: 'sam@offgrid.test',
      password: 'Gen3rated!pass'
    })
  })

  it('shows the offer only on the site the login was submitted to', () => {
    const offers = new SaveOffers()
    offers.hold(1, login())
    expect(offers.peek(1, 'https://other.test', 2000)).toBeNull()
  })

  it('tells the page when the offer updates a saved password', () => {
    const offers = new SaveOffers()
    offers.hold(1, login({ update: true }))
    expect(offers.peek(1, SITE, 2000)).toMatchObject({ update: true })
  })

  it('hands the login over once, then has nothing', () => {
    const offers = new SaveOffers()
    offers.hold(1, login())
    expect(offers.take(1, SITE, 2000)?.password).toBe('Gen3rated!pass')
    expect(offers.take(1, SITE, 2000)).toBeNull()
    expect(offers.peek(1, SITE, 2000)).toBeNull()
  })

  it('keeps each tab apart and refuses another site', () => {
    const offers = new SaveOffers()
    offers.hold(1, login())
    expect(offers.peek(2, SITE, 2000)).toBeNull()
    expect(offers.peek(1, 'https://evil.test', 2000)).toBeNull()
    expect(offers.take(1, 'https://evil.test', 2000)).toBeNull()
    // Still there for the right site.
    expect(offers.peek(1, SITE, 2000)).not.toBeNull()
  })

  it('forgets a login after two minutes, or when told not now', () => {
    const offers = new SaveOffers()
    offers.hold(1, login())
    expect(offers.peek(1, SITE, 1000 + SAVE_OFFER_TTL_MS)).not.toBeNull()
    expect(offers.peek(1, SITE, 1001 + SAVE_OFFER_TTL_MS)).toBeNull()
    expect(offers.take(1, SITE, 1000)).toBeNull()

    offers.hold(1, login())
    offers.drop(1)
    expect(offers.take(1, SITE, 1000)).toBeNull()
  })

  it('refuses an empty or oversized password and trims a huge username', () => {
    const offers = new SaveOffers()
    offers.hold(1, login({ password: '' }))
    expect(offers.peek(1, SITE, 1000)).toBeNull()
    offers.hold(1, login({ password: 'x'.repeat(MAX_SECRET_CHARS + 1) }))
    expect(offers.peek(1, SITE, 1000)).toBeNull()
    offers.hold(1, login({ username: 'u'.repeat(5000) }))
    expect(offers.peek(1, SITE, 1000)?.username).toHaveLength(MAX_SECRET_CHARS)
  })

  it('a newer submit in the same tab replaces the older one', () => {
    const offers = new SaveOffers()
    offers.hold(1, login({ password: 'first' }))
    offers.hold(1, login({ password: 'second' }))
    expect(offers.take(1, SITE, 1000)?.password).toBe('second')
  })

  it('words an origin it cannot parse as it is', () => {
    const offers = new SaveOffers()
    offers.hold(1, login({ origin: 'not a url' }))
    expect(offers.peek(1, 'not a url', 1000)?.site).toBe('not a url')
  })
})
