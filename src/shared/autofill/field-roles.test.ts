// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  classifyField,
  fieldHints,
  isCandidateField,
  isPasswordRole,
  roleFromAutocomplete
} from './field-roles'

function el(html: string): Element {
  document.body.innerHTML = html
  const found = document.body.querySelector('[data-t]') ?? document.body.firstElementChild
  if (!found) {
    throw new Error('no element')
  }
  return found
}

describe('roleFromAutocomplete', () => {
  it.each([
    ['username', 'username'],
    ['current-password', 'current-password'],
    ['new-password', 'new-password'],
    ['section-blue shipping postal-code', 'postal-code'],
    ['billing cc-number', 'cc-number'],
    ['work tel', 'tel'],
    ['username webauthn', 'username'],
    ['street-address', 'address-line1'],
    ['country-name', 'country'],
    ['cc-given-name', 'cc-name'],
    ['tel-national', 'tel'],
    ['  EMAIL  ', 'email'],
    ['one-time-code', 'one-time-code']
  ])('%j -> %s', (value, role) => {
    expect(roleFromAutocomplete(value)).toBe(role)
  })

  it.each([null, '', 'off', 'on', 'nickname', 'webauthn'])('%j -> null', (value) => {
    expect(roleFromAutocomplete(value)).toBeNull()
  })
})

describe('isCandidateField', () => {
  it.each([
    '<input>',
    '<input type="text">',
    '<input type="email">',
    '<input type="password">',
    '<input type="tel">',
    '<input type="number">',
    '<select></select>'
  ])('candidate: %s', (html) => expect(isCandidateField(el(html))).toBe(true))

  it.each([
    '<input type="hidden">',
    '<input type="checkbox">',
    '<input type="submit">',
    '<input type="file">',
    '<textarea></textarea>',
    '<button></button>'
  ])('not a candidate: %s', (html) => expect(isCandidateField(el(html))).toBe(false))
})

describe('fieldHints', () => {
  it('collects name, id, aria-label, placeholder and label text, split into words', () => {
    const e = el(
      '<label for="f">Card holder</label><input data-t id="f" name="cardNumber_main" aria-label="Pay" placeholder="Enter it">'
    )
    const hints = fieldHints(e)
    expect(hints).toContain('card number main')
    expect(hints).toContain('card holder')
    expect(hints).toContain('pay')
    expect(hints).toContain('enter it')
  })

  it('reads aria-labelledby', () => {
    const e = el(
      '<span id="l1">Postal</span><span id="l2">code</span><input data-t aria-labelledby="l1 l2 missing">'
    )
    expect(fieldHints(e)).toContain('postal code')
  })
})

describe('classifyField', () => {
  it('autocomplete wins over heuristics', () => {
    expect(classifyField(el('<input name="email" autocomplete="username">'))).toBe('username')
  })

  it('a text input with a password autocomplete token keeps it (show-password toggle)', () => {
    expect(classifyField(el('<input type="text" autocomplete="current-password">'))).toBe(
      'current-password'
    )
  })

  it('type=password is always a password role, whatever autocomplete says', () => {
    expect(classifyField(el('<input type="password" autocomplete="username">'))).toBe('password')
    expect(classifyField(el('<input type="password" autocomplete="cc-number">'))).toBe('password')
  })

  it.each([
    ['<input type="password" autocomplete="new-password">', 'new-password'],
    ['<input type="password" autocomplete="current-password">', 'current-password'],
    ['<input type="password" name="confirmPassword">', 'confirm-password'],
    ['<input type="password" name="password2">', 'confirm-password'],
    ['<input type="password" name="old_password">', 'current-password'],
    ['<input type="password" name="newPassword">', 'new-password'],
    ['<input type="password" name="pw">', 'password']
  ])('password heuristics: %s -> %s', (html, role) => {
    expect(classifyField(el(html))).toBe(role)
  })

  it.each([
    ['<input type="email">', 'email'],
    ['<input name="user_name">', 'username'],
    ['<input id="login">', 'username'],
    ['<input name="otp">', 'one-time-code'],
    ['<input name="cvv">', 'cc-csc'],
    ['<input name="cardNumber">', 'cc-number'],
    ['<input name="exp-month">', 'cc-exp-month'],
    ['<select name="expiry_year"></select>', 'cc-exp-year'],
    ['<input placeholder="MM / YY">', 'cc-exp'],
    ['<input name="nameOnCard">', 'cc-name'],
    ['<input name="zip">', 'postal-code'],
    ['<input name="address2">', 'address-line2'],
    ['<input name="street">', 'address-line1'],
    ['<input name="city">', 'address-level2'],
    ['<input name="state">', 'address-level1'],
    ['<select name="country"></select>', 'country'],
    ['<input name="phone">', 'tel'],
    ['<input name="company">', 'organization'],
    ['<input name="firstName">', 'given-name'],
    ['<input name="surname">', 'family-name'],
    ['<input name="fullName">', 'name'],
    ['<input type="tel" name="x1">', 'tel'],
    ['<label>E-mail <input data-t name="f2"></label>', 'email']
  ])('heuristics: %s -> %s', (html, role) => {
    expect(classifyField(el(html))).toBe(role)
  })

  it('unrecognised or non-candidate fields are null', () => {
    expect(classifyField(el('<input name="q1">'))).toBeNull()
    expect(classifyField(el('<input type="hidden" name="username">'))).toBeNull()
    expect(classifyField(el('<input type="checkbox" name="remember">'))).toBeNull()
  })
})

describe('isPasswordRole', () => {
  it('covers the four password roles only', () => {
    for (const r of ['password', 'current-password', 'new-password', 'confirm-password'] as const) {
      expect(isPasswordRole(r)).toBe(true)
    }
    expect(isPasswordRole('username')).toBe(false)
  })
})

describe('Bitwarden corner cases (docs/AUTOFILL_CORNER_CASES.md)', () => {
  it.each([
    ['<input type="search" name="username">', null],
    ['<input type="url" name="login">', null],
    ['<input type="date" name="username">', null]
  ])('#1 skips non-login input types: %s', (html, role) => {
    expect(classifyField(el(html))).toBe(role)
  })

  it.each([
    ['<input name="loginEmailAddress">', 'email'],
    ['<input id="user-id">', 'username'],
    ['<input name="userid">', 'username']
  ])('#14 normalises keywords: %s -> %s', (html, role) => {
    expect(classifyField(el(html))).toBe(role)
  })

  it.each([
    ['<input type="text" name="user_password">', 'password'],
    ['<input type="text" id="newPwd">', 'new-password'],
    ['<input type="text" name="passwordHint">', null],
    ['<input type="text" name="password_reminder">', null]
  ])('#17 a type=text box named like a password: %s -> %s', (html, role) => {
    expect(classifyField(el(html))).toBe(role)
  })

  it.each([
    '<input name="captcha_code">',
    '<input id="siteSearchQuery">',
    '<input name="find" placeholder="Find anything">',
    '<input type="password" name="forgot_password">'
  ])('#18/#19 never fills captcha, search or forgot fields: %s', (html) => {
    expect(classifyField(el(html))).toBeNull()
  })

  it('#18 still trusts an explicit autocomplete token over a search-like name', () => {
    expect(classifyField(el('<input name="query" autocomplete="username">'))).toBe('username')
  })

  it.each([
    ['<input type="text" name="totp_password">', 'one-time-code'],
    ['<input type="password" name="otp">', null],
    ['<input type="password" autocomplete="one-time-code">', 'one-time-code'],
    ['<input name="recovery_code">', null]
  ])('#20/#21 TOTP keywords make a code field, not a password: %s -> %s', (html, role) => {
    expect(classifyField(el(html))).toBe(role)
  })
})
