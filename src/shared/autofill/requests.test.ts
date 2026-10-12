import { expect, it } from 'vitest'
import { envelope, parseRequest } from '../messaging/contracts'

const values = { password: 'pw', isTrusted: true, origin: 'https://shop.test' }

it('requires an origin on every generated-password fill message', () => {
  for (const origin of [undefined, '', null, 42]) {
    expect(parseRequest(envelope({ ...values, type: 'autofill.newPassword', origin }))).toBeNull()
    expect(
      parseRequest(envelope({ ...values, type: 'vault.fillPassword', tabId: 7, origin }))
    ).toBeNull()
  }
  expect(parseRequest(envelope({ ...values, type: 'autofill.newPassword' }))).toEqual({
    ...values,
    type: 'autofill.newPassword'
  })
})

it('requires the caller tab id instead of permitting an active-tab fallback', () => {
  for (const tabId of [undefined, null, -1, 1.5, '7']) {
    expect(parseRequest(envelope({ ...values, type: 'vault.fillPassword', tabId }))).toBeNull()
  }
  expect(parseRequest(envelope({ ...values, type: 'vault.fillPassword', tabId: 7 }))).toEqual({
    ...values,
    type: 'vault.fillPassword',
    tabId: 7
  })
})

it('rejects invalid passwords and trust values', () => {
  for (const password of ['', null, 42, 'x'.repeat(1025)]) {
    expect(parseRequest(envelope({ ...values, type: 'autofill.newPassword', password }))).toBeNull()
  }
  expect(
    parseRequest(envelope({ ...values, type: 'autofill.newPassword', isTrusted: 'true' }))
  ).toBeNull()
})
