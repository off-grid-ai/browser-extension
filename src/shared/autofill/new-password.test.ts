// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import { fillNewPassword } from './fill'
import { canFill, type FieldSnapshot } from './safety'

const visible: FieldSnapshot = {
  rect: { x: 10, y: 10, width: 200, height: 30 },
  viewport: { width: 1000, height: 800 },
  display: 'block',
  visibility: 'visible',
  effectiveOpacity: 1,
  elementAtCentreIsSelf: true,
  disabled: false,
  readOnly: false
}
const options = {
  trigger: 'user-action' as const,
  isTrusted: true,
  snapshot: () => visible
}

beforeEach(() => {
  document.body.innerHTML = '<form><input type="password" autocomplete="new-password"></form>'
})

it('refuses a new password prepared for another origin without writing a field', () => {
  expect(
    fillNewPassword(document, 'secret', { ...options, revealedFor: 'https://other.test' })
  ).toEqual({ ok: false, reason: 'wrong_site' })
  expect(document.querySelector('input')?.value).toBe('')
})

it('fills a new password on the prepared origin', () => {
  expect(
    fillNewPassword(document, 'secret', { ...options, revealedFor: location.origin })
  ).toMatchObject({ ok: true, origin: location.origin })
  expect(document.querySelector('input')?.value).toBe('secret')
})

it('refuses a changed top origin even when the frame still matches the prepared origin', () => {
  expect(
    canFill({
      trigger: 'user-action',
      isTrusted: true,
      alreadyFilled: false,
      topUrl: 'https://www.example.com',
      frameUrl: 'https://auth.example.com',
      revealedFor: 'https://auth.example.com',
      formAction: null,
      fields: [visible]
    })
  ).toEqual({ ok: false, reason: 'wrong_site' })
})
