// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { signInFields } from './anchors'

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
