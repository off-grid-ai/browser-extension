import { describe, expect, it } from 'vitest'
import { MAX_SECRET_CHARS, SAVE_OFFER_TTL_MS, SaveOffers, shouldOfferSave } from './save-offer'

const SITE = 'https://shop.test'
const login = (over = {}) => ({
  origin: SITE,
  username: 'sam@offgrid.test',
  password: 'Gen3rated!pass',
  at: 1000,
  ...over
})

describe('shouldOfferSave', () => {
  it('offers only the password we generated and filled, exactly as submitted', () => {
    expect(shouldOfferSave({ password: 'abc' }, 'abc')).toBe(true)
    expect(shouldOfferSave({ password: 'abc-edited' }, 'abc')).toBe(false)
    expect(shouldOfferSave({ password: 'abc' }, null)).toBe(false)
    expect(shouldOfferSave(null, 'abc')).toBe(false)
  })
})

describe('SaveOffers', () => {
  it('tells the page the site and username, never the password', () => {
    const offers = new SaveOffers()
    offers.hold(1, login())
    const offer = offers.peek(1, SITE, 2000)
    expect(offer).toEqual({ site: 'shop.test', username: 'sam@offgrid.test' })
    expect(JSON.stringify(offer)).not.toContain('Gen3rated')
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
