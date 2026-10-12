import { describe, expect, it } from 'vitest'
import type { CardItem, IdentityItem, LoginItem, NoteItem } from '../vault/types'
import { FIELD_ROLES, type FieldRole } from './field-roles'
import { valueForRole } from './fill-values'

const login: LoginItem = {
  kind: 'login',
  title: 'Ex',
  urls: ['https://example.com'],
  username: 'demo',
  password: 'pw'
}
const card: CardItem = {
  kind: 'card',
  title: 'Visa',
  cardholder: 'Demo User',
  number: '4111111111111111',
  expMonth: 3,
  expYear: 2030,
  cvv: '123',
  brand: 'Visa'
}
const identity: IdentityItem = {
  kind: 'identity',
  title: 'Home',
  fullName: 'Demo Middle User',
  email: 'demo@example.com',
  phone: '5550100',
  address1: '1 Main St',
  address2: '',
  city: 'Springfield',
  region: 'IL',
  postalCode: '62701',
  country: 'US'
}
const note: NoteItem = { kind: 'note', title: 'n', body: 'secret body' }

const CARD_ROLES: readonly FieldRole[] = FIELD_ROLES.filter((r) => r.startsWith('cc-'))

describe('login values', () => {
  it('username and email get the username; password roles get the password', () => {
    expect(valueForRole(login, 'username')).toBe('demo')
    expect(valueForRole(login, 'email')).toBe('demo')
    expect(valueForRole(login, 'password')).toBe('pw')
    expect(valueForRole(login, 'current-password')).toBe('pw')
  })

  it('a login password never goes into a new-password or confirm box', () => {
    expect(valueForRole(login, 'new-password')).toBeNull()
    expect(valueForRole(login, 'confirm-password')).toBeNull()
  })

  it('one-time-code comes from extras only', () => {
    expect(valueForRole(login, 'one-time-code')).toBeNull()
    expect(valueForRole(login, 'one-time-code', { totp: '123456' })).toBe('123456')
  })

  it('never puts login data in card fields', () => {
    for (const r of CARD_ROLES) {
      expect(valueForRole(login, r)).toBeNull()
    }
  })
})

describe('card values', () => {
  it.each(['4111', '1234567', '4'.repeat(20), '4111 1111', 'abcdefgh'])(
    'leaves cc-number alone for an incomplete or invalid number %j',
    (number) => {
      expect(valueForRole({ ...card, number }, 'cc-number')).toBeNull()
    }
  )

  it.each(['12345678', '4111111111111111', '4'.repeat(19)])(
    'fills cc-number for a complete number %j',
    (number) => {
      expect(valueForRole({ ...card, number }, 'cc-number')).toBe(number)
    }
  )

  it('maps every card role', () => {
    expect(valueForRole(card, 'cc-name')).toBe('Demo User')
    expect(valueForRole(card, 'name')).toBe('Demo User')
    expect(valueForRole(card, 'cc-number')).toBe('4111111111111111')
    expect(valueForRole(card, 'cc-exp-month')).toBe('03')
    expect(valueForRole(card, 'cc-csc')).toBe('123')
    expect(valueForRole(card, 'cc-type')).toBe('Visa')
  })

  it('cc-exp is MM/YYYY by default, MM/YY when the box is short', () => {
    expect(valueForRole(card, 'cc-exp')).toBe('03/2030')
    expect(valueForRole(card, 'cc-exp', { maxLength: -1 })).toBe('03/2030')
    expect(valueForRole(card, 'cc-exp', { maxLength: 5 })).toBe('03/30')
    expect(valueForRole(card, 'cc-exp', { maxLength: 7 })).toBe('03/2030')
  })

  it('cc-exp-year is 4 digits unless the box holds fewer', () => {
    expect(valueForRole(card, 'cc-exp-year')).toBe('2030')
    expect(valueForRole(card, 'cc-exp-year', { maxLength: 2 })).toBe('30')
    expect(valueForRole(card, 'cc-exp-year', { maxLength: -1 })).toBe('2030')
    expect(valueForRole(card, 'cc-exp-year', { maxLength: 4 })).toBe('2030')
  })

  it('empty cvv, number and missing brand leave the field alone', () => {
    const bare: CardItem = { ...card, cvv: '', number: '' }
    delete (bare as { brand?: string }).brand
    expect(valueForRole(bare, 'cc-csc')).toBeNull()
    expect(valueForRole(bare, 'cc-number')).toBeNull()
    expect(valueForRole(bare, 'cc-type')).toBeNull()
  })

  it('never puts a card number into login fields', () => {
    for (const r of ['username', 'email', 'password', 'current-password'] as const) {
      expect(valueForRole(card, r)).toBeNull()
    }
  })
})

describe('identity values', () => {
  it('maps address fields', () => {
    expect(valueForRole(identity, 'name')).toBe('Demo Middle User')
    expect(valueForRole(identity, 'email')).toBe('demo@example.com')
    expect(valueForRole(identity, 'tel')).toBe('5550100')
    expect(valueForRole(identity, 'address-line1')).toBe('1 Main St')
    expect(valueForRole(identity, 'address-level2')).toBe('Springfield')
    expect(valueForRole(identity, 'address-level1')).toBe('IL')
    expect(valueForRole(identity, 'postal-code')).toBe('62701')
    expect(valueForRole(identity, 'country')).toBe('US')
  })

  it('splits the full name into given and family names', () => {
    expect(valueForRole(identity, 'given-name')).toBe('Demo Middle')
    expect(valueForRole(identity, 'family-name')).toBe('User')
    const mono: IdentityItem = { ...identity, fullName: 'Cher' }
    expect(valueForRole(mono, 'given-name')).toBe('Cher')
    expect(valueForRole(mono, 'family-name')).toBe('')
  })

  it('empty or absent values leave the field alone', () => {
    expect(valueForRole(identity, 'address-line2')).toBeNull()
    expect(valueForRole(identity, 'organization')).toBeNull()
    expect(valueForRole({ ...identity, company: 'Demo Co' }, 'organization')).toBe('Demo Co')
  })

  it('never fills passwords or card data', () => {
    expect(valueForRole(identity, 'password')).toBeNull()
    expect(valueForRole(identity, 'cc-number')).toBeNull()
  })
})

describe('notes', () => {
  it('a note never fills anything', () => {
    for (const r of FIELD_ROLES) {
      expect(valueForRole(note, r)).toBeNull()
    }
  })
})
