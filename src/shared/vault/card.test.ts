// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { captureCard, isPayButton } from '../autofill/fields'
import { holdsPaymentFrame } from '../autofill/safety'
import { EMPTY_CARD, isWholeNumber, keepsNewerItems, mergeCards, parseSubmittedCard } from './card'
import { applyField, emptyItem, FIELDS, readyToSave } from './edit'
import { parseItem } from './items'

const typed = { number: '4111 1111 1111 1111', expiry: '12/29', cardholder: 'Sam', cvv: '123' }

describe('a card read from a payment form', () => {
  const read = (html: string, framed = false) => {
    document.body.innerHTML = html
    return captureCard(document.body, framed)
  }

  it('takes each part from its own box', () => {
    expect(
      read(`<form><input autocomplete="cc-name" value="Sam"><input autocomplete="cc-number"
        value="4111 1111 1111 1111"><input autocomplete="cc-exp" value="12/29">
        <input type="password" name="cvv" value="123"></form>`)
    ).toEqual(typed)
  })

  it('joins a month and a year shown apart', () => {
    expect(
      read(`<form><input autocomplete="cc-number" value="4111111111111111">
        <select autocomplete="cc-exp-month"><option value="12" selected>12</option></select>
        <select autocomplete="cc-exp-year"><option value="2029" selected>2029</option></select></form>`)
        .expiry
    ).toBe('12/2029')
  })

  it('never reads a sign-in form', () => {
    expect(
      read(`<form><input autocomplete="username" value="sam"><input type="password"
        value="secret"></form>`)
    ).toEqual(EMPTY_CARD)
  })

  it('puts a card split over processor frames back together', () => {
    const number = read('<input autocomplete="cc-number" value="4111 1111 1111 1111">', true)
    const expiry = read('<input autocomplete="cc-exp" value="12/29">', true)
    expect(mergeCards([expiry, number, { ...EMPTY_CARD, cardholder: 'Sam', cvv: '123' }])).toEqual(
      typed
    )
  })

  it('knows a whole number from a half-typed one', () => {
    expect(isWholeNumber(typed.number)).toBe(true)
    expect(isWholeNumber('4111 1111')).toBe(false)
    expect(isWholeNumber('')).toBe(false)
  })

  it('knows the button that pays, and a processor frame', () => {
    document.body.innerHTML = `<button id="pay">Pay $20</button><button id="menu">Menu</button>
      <iframe src="https://js.stripe.com/v3/elements-inner-card.html"></iframe>`
    expect(isPayButton(document.getElementById('pay')!)).toBe(true)
    expect(isPayButton(document.getElementById('menu')!)).toBe(false)
    expect(holdsPaymentFrame(document.body)).toBe(true)
    document.body.innerHTML = '<iframe src="https://example.test/ad"></iframe>'
    expect(holdsPaymentFrame(document.body)).toBe(false)
  })
})

describe('parseSubmittedCard', () => {
  it('keeps the four texts and drops the rest', () => {
    expect(parseSubmittedCard({ ...typed, extra: 1 })).toEqual(typed)
  })
  it.each([null, 'x', { ...typed, cvv: 1 }, { ...typed, number: '4'.repeat(41) }])(
    'refuses %j',
    (v) => expect(parseSubmittedCard(v)).toBeNull()
  )
})

describe('what a desktop keeps', () => {
  it('counts one that names API keys, not an older one', () => {
    const status = { id: 'a', type: 'status', state: 'unlocked' } as const
    expect(keepsNewerItems({ ...status, kinds: ['login', 'key'] })).toBe(true)
    expect(keepsNewerItems(status)).toBe(false)
    expect(keepsNewerItems(null)).toBe(false)
  })

  it('marks the fields an older one would drop', () => {
    expect(FIELDS.card.filter((f) => f.later).map((f) => f.key)).toEqual(['pin', 'notes'])
    expect(FIELDS.login.some((f) => f.later)).toBe(false)
  })

  it('sends an emptied PIN empty, so it is cleared and not kept', () => {
    const withPin = applyField(emptyItem('card'), 'pin', '12 34')
    expect(withPin).toMatchObject({ pin: '1234' })
    expect(applyField(withPin, 'pin', '')).toMatchObject({ pin: '' })
  })
})

describe('an API key', () => {
  it('is saved with its label, secret and notes', () => {
    const key = applyField(
      applyField({ ...emptyItem('key'), title: 'Deploy' }, 'secret', 'tok_1'),
      'notes',
      'CI only'
    )
    expect(readyToSave(key)).toMatchObject({ ok: true })
    expect(parseItem(key)).toEqual(key)
    expect(parseItem({ ...key, secret: 4 })).toBeNull()
  })
})
