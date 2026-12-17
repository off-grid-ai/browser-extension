import { describe, expect, it } from 'vitest'
import {
  MAX_SECRET_CHARS,
  desktopAway,
  offerFor,
  offerForAnswer,
  SAVE_OFFER_TTL_MS,
  SaveOffers,
  shouldOfferSave,
  TICKET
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

  it('still offers when Desktop is away, marked so the card says to open it', () => {
    const away = { update: false, away: true }
    expect(offerForAnswer({ id: '1', type: 'denied', reason: 'desktop_unavailable' })).toEqual(away)
    expect(offerForAnswer({ id: '4', type: 'error', message: 'failed' })).toEqual(away)
    expect(offerForAnswer(null)).toEqual(away)
  })

  it('offers nothing to a browser with no vault to save to: not paired, or without Pro', () => {
    expect(offerForAnswer({ id: '2', type: 'denied', reason: 'not_paired' })).toBeNull()
    expect(offerForAnswer({ id: '3', type: 'denied', reason: 'pro_required' })).toBeNull()
  })

  it('tells a Desktop that is away from one that answered no', () => {
    expect(desktopAway(null)).toBe(true)
    expect(desktopAway({ id: '1', type: 'denied', reason: 'locked' })).toBe(false)
    expect(desktopAway({ id: '1', type: 'saved', uuid: 'u' } as never)).toBe(false)
  })
})

describe('SaveOffers', () => {
  const offersWithTickets = () => new SaveOffers(() => crypto.randomUUID())
  const ticketOf = (offers: SaveOffers, tabId = 1) =>
    offers.ticketFor(tabId, SITE, 2000)?.ticket ?? ''

  it('tells the page only a ticket: never the password, the username or the site', () => {
    const offers = offersWithTickets()
    offers.hold(1, login())
    const toPage = offers.ticketFor(1, SITE, 2000)
    expect(Object.keys(toPage ?? {})).toEqual(['ticket'])
    expect(toPage?.ticket).toMatch(TICKET)
    const wire = JSON.stringify(toPage)
    expect(wire).not.toContain('Gen3rated')
    expect(wire).not.toContain('sam@offgrid.test')
    expect(wire).not.toContain('shop.test')
  })

  it('gives the card the site, username and password for that ticket in that tab', () => {
    const offers = offersWithTickets()
    offers.hold(1, login())
    expect(offers.card(1, ticketOf(offers), 2000)).toEqual({
      site: 'shop.test',
      username: 'sam@offgrid.test',
      password: 'Gen3rated!pass'
    })
  })

  it('gives the card nothing for a wrong ticket, another tab or a stale login', () => {
    const offers = offersWithTickets()
    offers.hold(1, login())
    const ticket = ticketOf(offers)
    expect(offers.card(1, crypto.randomUUID(), 2000)).toBeNull()
    expect(offers.card(2, ticket, 2000)).toBeNull()
    expect(offers.login(2, ticket, 2000)).toBeNull()
    expect(offers.card(1, ticket, 1001 + SAVE_OFFER_TTL_MS)).toBeNull()
  })

  it('a newer submit gets a new ticket, and the old one opens nothing', () => {
    const offers = offersWithTickets()
    offers.hold(1, login({ password: 'first' }))
    const old = ticketOf(offers)
    offers.hold(1, login({ password: 'second' }))
    expect(offers.card(1, old, 2000)).toBeNull()
    expect(offers.login(1, ticketOf(offers), 2000)?.password).toBe('second')
  })

  it('asks the same ticket again for a reloaded page', () => {
    const offers = offersWithTickets()
    offers.hold(1, login())
    expect(ticketOf(offers)).toBe(ticketOf(offers))
  })

  it('shows the offer only on the site the login was submitted to', () => {
    const offers = offersWithTickets()
    offers.hold(1, login())
    expect(offers.ticketFor(1, 'https://other.test', 2000)).toBeNull()
    expect(offers.ticketFor(2, SITE, 2000)).toBeNull()
  })

  it('tells the card when Desktop was away, so it says to open it', () => {
    const offers = offersWithTickets()
    offers.hold(1, login({ away: true }))
    expect(offers.card(1, ticketOf(offers), 2000)).toMatchObject({ away: true })
  })

  it('tells the card when the offer updates a saved password', () => {
    const offers = offersWithTickets()
    offers.hold(1, login({ update: true }))
    expect(offers.card(1, ticketOf(offers), 2000)).toMatchObject({ update: true })
  })

  it('hands the login over once, without its ticket, then has nothing', () => {
    const offers = offersWithTickets()
    offers.hold(1, login())
    const ticket = ticketOf(offers)
    expect(offers.login(1, ticket, 2000)).toEqual(login())
    // A refused save keeps it: the same ticket saves again once Desktop is back.
    expect(offers.login(1, ticket, 2000)).toEqual(login())
    offers.drop(1, ticket)
    expect(offers.login(1, ticket, 2000)).toBeNull()
    expect(offers.ticketFor(1, SITE, 2000)).toBeNull()
  })

  it('forgets a login after two minutes, or when told not now with its ticket', () => {
    const offers = offersWithTickets()
    offers.hold(1, login())
    expect(offers.ticketFor(1, SITE, 1000 + SAVE_OFFER_TTL_MS)).not.toBeNull()
    expect(offers.ticketFor(1, SITE, 1001 + SAVE_OFFER_TTL_MS)).toBeNull()

    offers.hold(1, login())
    offers.drop(1, crypto.randomUUID())
    const ticket = ticketOf(offers)
    expect(ticket).toMatch(TICKET)
    offers.drop(1, ticket)
    expect(offers.login(1, ticket, 1000)).toBeNull()
  })

  it('refuses an empty or oversized password and trims a huge username', () => {
    const offers = offersWithTickets()
    offers.hold(1, login({ password: '' }))
    expect(offers.ticketFor(1, SITE, 1000)).toBeNull()
    offers.hold(1, login({ password: 'x'.repeat(MAX_SECRET_CHARS + 1) }))
    expect(offers.ticketFor(1, SITE, 1000)).toBeNull()
    offers.hold(1, login({ username: 'u'.repeat(5000) }))
    expect(offers.card(1, ticketOf(offers), 1000)).toHaveProperty(
      'username.length',
      MAX_SECRET_CHARS
    )
  })

  it('holds a submitted card, to be saved by its own ticket and never as a login', () => {
    const offers = offersWithTickets()
    const card = { number: '4111 1111 1111 1111', expiry: '12/29', cardholder: 'Sam', cvv: '123' }
    offers.holdCard(1, { origin: SITE, card, at: 0, update: true })
    const ticket = ticketOf(offers)
    expect(offers.card(1, ticket, 1000)).toMatchObject({ card, update: true })
    expect(offers.login(1, ticket, 1000)).toBeNull()
    expect(offers.holdsCard(1, ticket, 1000)).toBe(true)
    expect(offers.holdsCard(2, ticket, 1000)).toBe(false)
    offers.drop(1, ticket)
    expect(offers.holdsCard(1, ticket, 1000)).toBe(false)
  })

  it('words an origin it cannot parse as it is', () => {
    const offers = offersWithTickets()
    offers.hold(1, login({ origin: 'not a url' }))
    const ticket = offers.ticketFor(1, 'not a url', 1000)?.ticket ?? ''
    expect(offers.card(1, ticket, 1000)?.site).toBe('not a url')
  })
})
