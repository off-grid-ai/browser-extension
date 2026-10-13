// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import type { AuthenticatorItem, CardItem, LoginItem } from '../vault/types'
import type { FillableElement } from './fields'
import { fillItem, fillNewPassword, scanForms } from './fill'
import type { FieldSnapshot } from './safety'

// jsdom has no layout, so geometry comes from this: visible unless the element is marked.
function snapshot(el: FillableElement): FieldSnapshot {
  const hidden = el.dataset.test === 'hidden'
  const covered = el.dataset.test === 'covered'
  return {
    rect: hidden ? { x: 0, y: 0, width: 0, height: 0 } : { x: 10, y: 10, width: 200, height: 30 },
    viewport: { width: 1000, height: 800 },
    display: 'block',
    visibility: 'visible',
    effectiveOpacity: 1,
    elementAtCentreIsSelf: !covered,
    disabled: el.disabled,
    readOnly: false
  }
}

const user = { trigger: 'user-action' as const, isTrusted: true, snapshot }

const login: LoginItem = {
  kind: 'login',
  title: 'Demo',
  urls: ['https://shop.test'],
  username: 'demo@offgrid.test',
  password: 'correct-horse-battery'
}

const card: CardItem = {
  kind: 'card',
  title: 'Demo card',
  cardholder: 'Sam Demo',
  number: '4111111111111111',
  expMonth: 4,
  expYear: 2030,
  cvv: '123'
}

function page(html: string) {
  document.body.innerHTML = html
}

const value = (sel: string) => (document.querySelector(sel) as HTMLInputElement).value

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('fillItem', () => {
  it('fills a login form', () => {
    page(
      `<form><input name="email" autocomplete="username"><input type="password" autocomplete="current-password"></form>`
    )
    expect(fillItem(document, login, user)).toEqual({
      ok: true,
      filled: 2,
      formKind: 'login',
      origin: location.origin
    })
    expect(value('[name=email]')).toBe('demo@offgrid.test')
    expect(value('[type=password]')).toBe('correct-horse-battery')
  })

  it('fills a one-time code when given one', () => {
    page(`<form><input autocomplete="one-time-code" name="otp"></form>`)
    expect(fillItem(document, login, { ...user, totp: '123456' }).ok).toBe(true)
    expect(value('[name=otp]')).toBe('123456')
  })

  it('fills only the one-time code from an authenticator account', () => {
    page(
      `<form><input name="email" autocomplete="username"><input autocomplete="one-time-code" name="otp"></form>`
    )
    const authenticator: AuthenticatorItem = {
      kind: 'authenticator',
      title: 'Shop',
      issuer: 'Shop',
      account: 'demo@offgrid.test',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      urls: ['https://shop.test']
    }
    expect(fillItem(document, authenticator, { ...user, totp: '654321' }).ok).toBe(true)
    expect(value('[name=otp]')).toBe('654321')
    expect(value('[name=email]')).toBe('')
  })

  it('fills a card form and picks it over an unrelated form', () => {
    page(`
      <form id="news"><input name="email" autocomplete="email"></form>
      <form id="pay">
        <input autocomplete="cc-name" name="n"><input autocomplete="cc-number" name="num">
        <input autocomplete="cc-exp" name="exp"><input autocomplete="cc-csc" name="cvc">
      </form>`)
    const out = fillItem(document, card, user)
    expect(out).toMatchObject({ ok: true, formKind: 'card' })
    expect(value('[name=num]')).toBe('4111111111111111')
    expect(value('[name=email]')).toBe('')
  })

  it('reports no matching form', () => {
    page('<form><input name="search"></form>')
    expect(fillItem(document, card, user)).toEqual({ ok: false, reason: 'no_matching_form' })
  })

  // Clickjacking negatives: each must leave every field EMPTY.
  it('never writes a hidden field: the decoy password box stays empty', () => {
    page(
      `<form><input autocomplete="username" name="u"><input type="password" name="p" data-test="hidden"></form>`
    )
    expect(fillItem(document, login, user)).toEqual({
      ok: true,
      filled: 1,
      formKind: 'login',
      origin: location.origin
    })
    expect(value('[name=u]')).toBe('demo@offgrid.test')
    expect(value('[name=p]')).toBe('')
  })

  it("fills Google's email step, skipping its hidden helper password box", () => {
    page(`<form action="" method="post">
      <input type="email" autocomplete="username webauthn" name="identifier" id="identifierId">
      <input type="password" name="hiddenPassword" tabindex="-1" aria-hidden="true" data-test="hidden">
    </form>`)
    expect(fillItem(document, login, user)).toMatchObject({ ok: true, filled: 1 })
    expect(value('#identifierId')).toBe('demo@offgrid.test')
    expect(value('[name=hiddenPassword]')).toBe('')
  })

  it("fills Google's password step, not the hidden copy of the email step", () => {
    // Two forms: the earlier step's email kept hidden, then the visible password box. The
    // hidden form has as many fillable fields, so counting all fields picked the wrong form.
    page(`
      <form id="old"><input type="email" autocomplete="username" name="identifier" data-test="hidden">
        <input type="password" name="hiddenPassword" data-test="hidden"></form>
      <form id="pwd"><input type="password" name="Passwd" autocomplete="current-password"></form>`)
    expect(fillItem(document, login, user)).toMatchObject({ ok: true, filled: 1 })
    expect(value('[name=Passwd]')).toBe('correct-horse-battery')
    expect(value('[name=identifier]')).toBe('')
    expect(value('[name=hiddenPassword]')).toBe('')
  })

  it('refuses when every field it could fill is hidden', () => {
    page(
      `<form><input autocomplete="username" name="u" data-test="hidden"><input type="password" data-test="hidden"></form>`
    )
    expect(fillItem(document, login, user)).toEqual({ ok: false, reason: 'field_zero_size' })
    expect(value('[name=u]')).toBe('')
  })

  it('never writes a field something is drawn over', () => {
    page(
      `<form><input autocomplete="username" data-test="covered" name="u"><input type="password" name="p"></form>`
    )
    expect(fillItem(document, login, user)).toMatchObject({ ok: true, filled: 1 })
    expect(value('[name=u]')).toBe('')
    expect(value('[name=p]')).toBe('correct-horse-battery')
  })

  it('refuses when every field is covered', () => {
    page(
      `<form><input autocomplete="username" data-test="covered" name="u"><input type="password" data-test="covered"></form>`
    )
    expect(fillItem(document, login, user)).toEqual({ ok: false, reason: 'field_covered' })
    expect(value('[name=u]')).toBe('')
  })

  it('refuses a synthetic event', () => {
    page(`<form><input autocomplete="username" name="u"><input type="password"></form>`)
    expect(fillItem(document, login, { ...user, isTrusted: false })).toEqual({
      ok: false,
      reason: 'untrusted_event'
    })
  })

  it('refuses anything but a user action', () => {
    page(`<form><input autocomplete="username" name="u"><input type="password"></form>`)
    expect(fillItem(document, login, { ...user, trigger: 'page-load' })).toEqual({
      ok: false,
      reason: 'not_user_initiated'
    })
  })

  it('refuses a form that posts to another site', () => {
    page(
      `<form action="https://evil.example/steal"><input autocomplete="username" name="u"><input type="password"></form>`
    )
    expect(fillItem(document, login, user)).toEqual({
      ok: false,
      reason: 'cross_origin_form_action'
    })
    expect(value('[name=u]')).toBe('')
  })
})

describe('fillNewPassword', () => {
  it('fills the new and confirm boxes of a sign-up form, never the username', () => {
    page(`<form>
      <input autocomplete="username" name="u">
      <input type="password" autocomplete="new-password" name="p1">
      <input type="password" name="p2" placeholder="Confirm password">
    </form>`)
    expect(fillNewPassword(document, 'Gen-3rated!pw', user)).toMatchObject({ ok: true, filled: 2 })
    expect(value('[name=p1]')).toBe('Gen-3rated!pw')
    expect(value('[name=p2]')).toBe('Gen-3rated!pw')
    expect(value('[name=u]')).toBe('')
  })

  it('does not put a new password into a login form', () => {
    page(
      `<form><input autocomplete="username"><input type="password" autocomplete="current-password"></form>`
    )
    expect(fillNewPassword(document, 'x', user)).toEqual({ ok: false, reason: 'no_matching_form' })
  })
})

describe('scanForms', () => {
  it('lists the fillable forms, ignoring unknown ones', () => {
    page(
      `<form><input autocomplete="username"><input type="password"></form><form><input name="q"></form>`
    )
    expect(scanForms(document)).toEqual(['login'])
  })
})

describe('which form gets the login (Bitwarden #30, #31)', () => {
  it('a sign-in beats a sign-up with as many fillable fields', () => {
    page(`
      <form id="up"><input id="u1" name="username"><input id="p1" type="password" name="new-password" autocomplete="new-password"></form>
      <form id="in"><input id="u2" name="username"><input id="p2" type="password" name="password"></form>`)
    const r = fillItem(document, login, user)
    expect(r).toMatchObject({ ok: true, formKind: 'login' })
    expect(value('#u2')).toBe(login.username)
    expect(value('#u1')).toBe('')
  })

  it("a pick from the in-field list fills only the focused field's form", () => {
    page(`
      <form><input id="a" name="username"><input id="ap" type="password" name="password"></form>
      <form><input id="b" name="username"><input id="bp" type="password" name="password"></form>`)
    const within = document.querySelector('#b') as Element
    expect(fillItem(document, login, { ...user, within })).toMatchObject({ ok: true, filled: 2 })
    expect(value('#b')).toBe(login.username)
    expect(value('#a')).toBe('')
  })

  it('a field outside every form finds no form to fill', () => {
    page(
      `<form><input name="username"><input type="password" name="password"></form><p id="x"></p>`
    )
    const within = document.querySelector('#x') as Element
    expect(fillItem(document, login, { ...user, within })).toEqual({
      ok: false,
      reason: 'no_matching_form'
    })
  })
})
