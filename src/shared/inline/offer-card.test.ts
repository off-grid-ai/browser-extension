import { describe, expect, it } from 'vitest'
import { envelope } from '../messaging/contracts'
import {
  MAX_CARD_HEIGHT,
  OFFER_CARD_PATH,
  parseCardFrameMessage,
  parseOfferCardRequest
} from './offer-card'
import { MAX_SECRET_CHARS, SaveOffers, TICKET } from './save-offer'

const TICKET_A = '0f8b6a2e-3c1d-4e5f-9a7b-1c2d3e4f5a6b'

describe('parseOfferCardRequest', () => {
  it('accepts get and not now with a ticket SaveOffers issues', () => {
    const offers = new SaveOffers(() => crypto.randomUUID())
    offers.hold(1, { origin: 'https://shop.test', username: 'sam', password: 'pw', at: 0 })
    const ticket = offers.ticketFor(1, 'https://shop.test', 0)?.ticket ?? ''
    expect(ticket).toMatch(TICKET)
    for (const type of ['offerCard.get', 'offerCard.discard'] as const) {
      expect(parseOfferCardRequest(envelope({ type, ticket, tabId: 99 }))).toEqual({
        type,
        ticket
      })
    }
  })

  it('accepts save with the edited username and password and the click flag', () => {
    expect(
      parseOfferCardRequest(
        envelope({
          type: 'offerCard.save',
          ticket: TICKET_A,
          isTrusted: true,
          username: '',
          password: 'New-pass'
        })
      )
    ).toEqual({
      type: 'offerCard.save',
      ticket: TICKET_A,
      isTrusted: true,
      username: '',
      password: 'New-pass'
    })
  })

  it('refuses a missing or malformed ticket', () => {
    for (const ticket of [undefined, '', 'not-a-ticket', `${TICKET_A}x`, 7]) {
      expect(parseOfferCardRequest(envelope({ type: 'offerCard.get', ticket }))).toBeNull()
    }
  })

  it('refuses a save without the click flag, with an empty or oversized password, or a bad username', () => {
    const save = { type: 'offerCard.save', ticket: TICKET_A, isTrusted: true, username: 'sam' }
    for (const over of [
      { password: 'pw', isTrusted: undefined },
      { password: '' },
      { password: 'x'.repeat(MAX_SECRET_CHARS + 1) },
      { password: 'pw', username: 7 },
      { password: 'pw', username: 'u'.repeat(MAX_SECRET_CHARS + 1) }
    ]) {
      expect(parseOfferCardRequest(envelope({ ...save, ...over }))).toBeNull()
    }
  })

  it('refuses another source, an unknown type and non-objects', () => {
    expect(parseOfferCardRequest({ source: 'page', payload: { type: 'offerCard.get' } })).toBeNull()
    expect(
      parseOfferCardRequest(envelope({ type: 'inline.pendingSave', ticket: TICKET_A }))
    ).toBeNull()
    expect(parseOfferCardRequest(envelope(null))).toBeNull()
    expect(parseOfferCardRequest(null)).toBeNull()
    expect(parseOfferCardRequest('offerCard.get')).toBeNull()
  })
})

describe('parseCardFrameMessage', () => {
  it('reads the height and close messages, clamping the height', () => {
    expect(parseCardFrameMessage({ offgridOffer: 'close' })).toEqual({ offgridOffer: 'close' })
    expect(parseCardFrameMessage({ offgridOffer: 'size', height: 180.2 })).toEqual({
      offgridOffer: 'size',
      height: 181
    })
    expect(parseCardFrameMessage({ offgridOffer: 'size', height: 1e6 })).toEqual({
      offgridOffer: 'size',
      height: MAX_CARD_HEIGHT
    })
    expect(parseCardFrameMessage({ offgridOffer: 'size', height: -5 })).toEqual({
      offgridOffer: 'size',
      height: 0
    })
  })

  it('ignores anything else a page might post', () => {
    for (const data of [
      null,
      'close',
      {},
      { offgridOffer: 'size' },
      { offgridOffer: 'size', height: Number.NaN },
      { offgridOffer: 'size', height: '100' },
      { offgridOffer: 'save' }
    ]) {
      expect(parseCardFrameMessage(data)).toBeNull()
    }
  })
})

describe('OFFER_CARD_PATH', () => {
  it('is the card page the build emits', async () => {
    const { existsSync } = await import('node:fs')
    expect(existsSync(new URL(`../../../${OFFER_CARD_PATH}`, import.meta.url))).toBe(true)
  })
})
