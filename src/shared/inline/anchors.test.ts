// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { cardFields, inlineAllowed, newPasswordFields, signInFields } from './anchors'

const ids = (html: string) => {
  document.body.innerHTML = html
  return signInFields(document.body).map((el) => el.id)
}

describe('signInFields', () => {
  it('marks the username and password of a sign-in form', () => {
    expect(
      ids(`<form><input id="u" autocomplete="username"><input id="p" type="password"
        autocomplete="current-password"><button>Sign in</button></form>`)
    ).toEqual(['u', 'p'])
  })

  it('marks a one-field "email or phone" first step', () => {
    expect(ids(`<form><input id="e" type="email" autocomplete="username"></form>`)).toEqual(['e'])
  })

  it('leaves sign-up, card and search fields alone', () => {
    expect(
      ids(`<form><input id="u" autocomplete="username"><input id="n" type="password"
        autocomplete="new-password"><input id="c" type="password" autocomplete="new-password"></form>`)
    ).toEqual([])
    expect(ids(`<form><input id="cc" autocomplete="cc-number"></form>`)).toEqual([])
    expect(ids(`<input id="q" type="search" name="q">`)).toEqual([])
  })
})

describe('newPasswordFields', () => {
  const newIds = (html: string) => {
    document.body.innerHTML = html
    return newPasswordFields(document.body).map((el) => el.id)
  }

  it('marks the new and confirm boxes of a sign-up form, not its email', () => {
    expect(
      newIds(`<form><input id="e" type="email" autocomplete="email"><input id="n" type="password"
        autocomplete="new-password"><input id="c" type="password" autocomplete="new-password"
        placeholder="Confirm password"><button>Create account</button></form>`)
    ).toEqual(['n', 'c'])
  })

  it('marks the new boxes of a change-password form, never the current one', () => {
    expect(
      newIds(`<form><input id="cur" type="password" autocomplete="current-password"><input
        id="n" type="password" autocomplete="new-password"><input id="c" type="password"
        autocomplete="new-password"></form>`)
    ).toEqual(['n', 'c'])
  })

  it('leaves sign-in, card and locked fields alone', () => {
    expect(
      newIds(`<form><input autocomplete="username"><input type="password"
        autocomplete="current-password"></form>`)
    ).toEqual([])
    expect(newIds(`<form><input id="cc" autocomplete="cc-number"></form>`)).toEqual([])
    expect(
      newIds(`<form><input id="n" type="password" autocomplete="new-password" readonly><input
        id="c" type="password" autocomplete="new-password" disabled></form>`)
    ).toEqual([])
  })

  it('never overlaps the sign-in fields', () => {
    document.body.innerHTML = `<form><input autocomplete="username"><input type="password"
      autocomplete="new-password"><input type="password" autocomplete="new-password"></form>`
    const both = [...signInFields(document.body), ...newPasswordFields(document.body)]
    expect(new Set(both).size).toBe(both.length)
  })
})

describe('inlineAllowed', () => {
  const page = {
    protocol: 'https:',
    origin: 'https://shop.test',
    sandboxed: false,
    htmlOpacity: 1,
    bodyOpacity: 1,
    html: true
  }

  it('allows an ordinary web page', () => {
    expect(inlineAllowed(page)).toBe(true)
    expect(inlineAllowed({ ...page, protocol: 'http:', bodyOpacity: 0.61 })).toBe(true)
  })

  it.each([
    ['a browser page', { protocol: 'chrome:' }],
    ['an SVG or XML file', { html: false }],
    ['an opaque sandboxed frame', { origin: 'null' }],
    ['a sandboxed frame the parent shows', { sandboxed: true }],
    ['a faded body', { bodyOpacity: 0.5 }],
    ['a faded root', { htmlOpacity: 0.6 }]
  ])('refuses %s', (_name, change) => {
    expect(inlineAllowed({ ...page, ...change })).toBe(false)
  })
})

describe('signInFields skips fields the user cannot type into', () => {
  it('leaves out read-only and disabled boxes', () => {
    document.body.innerHTML = `<form>
      <input name="username" readonly><input type="password" name="password" disabled>
    </form>`
    expect(signInFields(document.body)).toEqual([])
  })
})

describe('cardFields', () => {
  const cardIds = (html: string, framed = false) => {
    document.body.innerHTML = html
    return cardFields(document.body, framed).map((el) => el.id)
  }

  it('marks every card box of a payment form, the masked security code too', () => {
    expect(
      cardIds(`<form><input id="name" autocomplete="cc-name"><input id="n" autocomplete="cc-number">
        <input id="e" autocomplete="cc-exp"><input id="c" type="password" name="cvv">
        <input id="mail" type="email" autocomplete="email"><button>Pay</button></form>`)
    ).toEqual(['name', 'n', 'e', 'c'])
  })

  it('leaves a sign-in form alone, and boxes the person cannot type in', () => {
    expect(
      cardIds(`<form><input id="u" autocomplete="username"><input id="p" type="password"></form>`)
    ).toEqual([])
    expect(
      cardIds(`<form><input id="n" autocomplete="cc-number" readonly>
        <input id="c" autocomplete="cc-csc" disabled></form>`)
    ).toEqual([])
  })

  it('marks one box alone only in a card processor frame', () => {
    const alone = '<input id="e" autocomplete="cc-exp">'
    expect(cardIds(alone, true)).toEqual(['e'])
  })
})
