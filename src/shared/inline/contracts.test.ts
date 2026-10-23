import { describe, expect, it } from 'vitest'
import { envelope } from '../messaging/contracts'
import { filterAccounts, parseInlineRequest } from './contracts'

describe('parseInlineRequest', () => {
  it('accepts the account requests', () => {
    expect(parseInlineRequest(envelope({ type: 'inline.matches' }))).toEqual({
      type: 'inline.matches'
    })
    expect(parseInlineRequest(envelope({ type: 'inline.unlock', extra: 1 }))).toEqual({
      type: 'inline.unlock'
    })
    expect(
      parseInlineRequest(envelope({ type: 'inline.fill', uuid: 'gh-1', isTrusted: true }))
    ).toEqual({ type: 'inline.fill', uuid: 'gh-1', isTrusted: true })
  })

  it('never carries a site, and refuses everything a page might try', () => {
    const withOrigin = parseInlineRequest(
      envelope({ type: 'inline.fill', uuid: 'a', isTrusted: true, origin: 'https://evil.test' })
    )
    expect(withOrigin).toEqual({ type: 'inline.fill', uuid: 'a', isTrusted: true })
    for (const bad of [
      null,
      'x',
      { payload: { type: 'inline.matches' } },
      envelope({ type: 'vault', request: { id: 'a', type: 'list' } }),
      envelope({ type: 'pageText' }),
      envelope({ type: 'inline.fill', uuid: '../../x', isTrusted: true }),
      envelope({ type: 'inline.fill', uuid: 'a' })
    ]) {
      expect(parseInlineRequest(bad)).toBeNull()
    }
  })
})

describe('parseInlineRequest: the suggested password and its save offer', () => {
  it('ignores page-side generation options and site values', () => {
    expect(
      parseInlineRequest(
        envelope({
          type: 'inline.generate',
          prefs: { length: 1 },
          origin: 'https://evil.test'
        })
      )
    ).toEqual({ type: 'inline.generate' })
  })

  it('accepts the save offer requests, and a trusted flag on the clicks', () => {
    for (const type of ['inline.pendingSave', 'inline.discardSave']) {
      expect(parseInlineRequest(envelope({ type, origin: 'https://evil.test' }))).toEqual({ type })
    }
    for (const type of ['inline.save', 'inline.openVault']) {
      expect(parseInlineRequest(envelope({ type, isTrusted: true }))).toEqual({
        type,
        isTrusted: true
      })
      expect(parseInlineRequest(envelope({ type }))).toBeNull()
    }
    expect(
      parseInlineRequest(
        envelope({ type: 'inline.offerSave', username: 'sam', password: 'pw', origin: 'x' })
      )
    ).toEqual({ type: 'inline.offerSave', username: 'sam', password: 'pw' })
  })

  it('carries the username and password the user edited in the offer', () => {
    expect(
      parseInlineRequest(
        envelope({
          type: 'inline.save',
          isTrusted: true,
          username: 'sam@x.test',
          password: 'New-pass'
        })
      )
    ).toEqual({
      type: 'inline.save',
      isTrusted: true,
      username: 'sam@x.test',
      password: 'New-pass'
    })
    for (const edit of [{ password: '' }, { password: 'x'.repeat(1025) }, { username: 7 }]) {
      expect(
        parseInlineRequest(envelope({ type: 'inline.save', isTrusted: true, ...edit }))
      ).toBeNull()
    }
  })

  it('refuses a save offer with no password, a bad shape or an oversized field', () => {
    for (const payload of [
      { type: 'inline.offerSave', username: 'sam', password: '' },
      { type: 'inline.offerSave', username: 1, password: 'pw' },
      { type: 'inline.offerSave', username: 'sam' },
      { type: 'inline.offerSave', username: 'sam', password: 'x'.repeat(1025) },
      { type: 'inline.offerSave', username: 'u'.repeat(1025), password: 'pw' }
    ]) {
      expect(parseInlineRequest(envelope(payload))).toBeNull()
    }
  })
})

describe("parseInlineRequest: the desktop vault's real ids", () => {
  it('accepts a KeePass id, which is base64 with / + and =', () => {
    // Found against the real desktop: these were refused, so every in-field pick did nothing
    // while Fill in the panel (which accepts them) worked.
    for (const uuid of ['7d1/6q3lgW198mizNN6hog==', 'a+b/c==']) {
      expect(parseInlineRequest(envelope({ type: 'inline.fill', uuid, isTrusted: true }))).toEqual({
        type: 'inline.fill',
        uuid,
        isTrusted: true
      })
    }
  })
})

describe('filterAccounts', () => {
  const accounts = [
    { uuid: '1', title: 'Google', username: 'mac@boringmarketing.test' },
    { uuid: '2', title: 'Google', username: 'mac@allen.test' }
  ]

  it('narrows by what was typed, by username or title', () => {
    expect(filterAccounts(accounts, 'allen').map((a) => a.uuid)).toEqual(['2'])
    expect(filterAccounts(accounts, '  ')).toBe(accounts)
    expect(filterAccounts(accounts, 'GOOGLE')).toHaveLength(2)
  })

  it('shows every account when the field holds an address none of them match', () => {
    expect(filterAccounts(accounts, 'someone@else.test')).toBe(accounts)
  })
})
