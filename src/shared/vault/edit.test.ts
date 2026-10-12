import { describe, expect, it } from 'vitest'
import { ENTRY_KINDS } from './types'
import { applyField, emptyItem, FIELDS, fieldText, readyToSave, TOGGLE_ON } from './edit'

describe('FIELDS', () => {
  it('describes every kind, with a name field first', () => {
    for (const kind of ENTRY_KINDS) {
      expect(FIELDS[kind][0]?.key).toBe('title')
    }
  })

  it('marks secrets and the generator field', () => {
    expect(FIELDS.login.find((f) => f.key === 'password')).toMatchObject({
      secret: true,
      generate: true
    })
    expect(FIELDS.card.find((f) => f.key === 'cvv')?.secret).toBe(true)
  })

  it('offers every field the desktop vault stores', () => {
    for (const kind of ENTRY_KINDS) {
      const keys = FIELDS[kind].map((f) => f.key)
      expect(keys).toContain('folder')
      expect(keys).toContain('favorite')
    }
    expect(FIELDS.login.find((f) => f.key === 'totpSecret')?.secret).toBe(true)
  })
})

describe('favorite', () => {
  it('turns on and off from the toggle, and shows only when on', () => {
    const login = emptyItem('login')
    const starred = applyField(login, 'favorite', TOGGLE_ON)
    expect(starred).toMatchObject({ favorite: true })
    expect(fieldText(starred, 'favorite')).toBe(TOGGLE_ON)
    const cleared = applyField(starred, 'favorite', '')
    expect(cleared).not.toHaveProperty('favorite')
    expect(fieldText(cleared, 'favorite')).toBe('')
  })
})

describe('emptyItem / fieldText / applyField', () => {
  it('creates an empty item of each kind', () => {
    for (const kind of ENTRY_KINDS) {
      expect(emptyItem(kind).kind).toBe(kind)
    }
  })

  it('splits urls and shows them joined', () => {
    const item = applyField(
      emptyItem('login'),
      'urls',
      'https://a.test, https://b.test  https://c.test'
    )
    expect(item.kind === 'login' && item.urls).toEqual([
      'https://a.test',
      'https://b.test',
      'https://c.test'
    ])
    expect(fieldText(item, 'urls')).toBe('https://a.test, https://b.test, https://c.test')
  })

  it('parses expiry numbers and normalises card digits', () => {
    let item = applyField(emptyItem('card'), 'number', '4111 1111-1111 1111')
    item = applyField(item, 'expMonth', '04')
    item = applyField(item, 'expYear', 'x')
    expect(item).toMatchObject({ number: '4111111111111111', expMonth: 4, expYear: 0 })
    expect(fieldText(item, 'expMonth')).toBe('4')
  })

  it('drops an optional field when cleared, keeps a required one empty', () => {
    let item = applyField(emptyItem('login'), 'folder', 'Work')
    expect(fieldText(item, 'folder')).toBe('Work')
    item = applyField(item, 'folder', '')
    expect('folder' in item).toBe(false)
    item = applyField(item, 'username', '')
    expect(fieldText(item, 'username')).toBe('')
  })

  it('shows nothing for a missing field', () => {
    expect(fieldText(emptyItem('note'), 'folder')).toBe('')
  })
})

describe('readyToSave', () => {
  it('needs a name', () => {
    expect(readyToSave(emptyItem('note'))).toEqual({ ok: false, reason: 'Give it a name.' })
  })

  it('accepts a complete login', () => {
    let item = applyField(emptyItem('login'), 'title', 'Demo')
    item = applyField(item, 'urls', 'https://demo.test')
    item = applyField(item, 'password', 'pw')
    expect(readyToSave(item).ok).toBe(true)
  })

  it('keeps folder, favorite, one-time code secret and every website on save', () => {
    let item = applyField(emptyItem('login'), 'title', 'Demo')
    item = applyField(item, 'urls', 'https://demo.test, https://app.demo.test')
    item = applyField(item, 'password', 'Demo-Password-1')
    item = applyField(item, 'totpSecret', 'JBSWY3DPEHPK3PXP')
    item = applyField(item, 'folder', 'Work/Email')
    item = applyField(item, 'favorite', TOGGLE_ON)
    expect(readyToSave(item)).toMatchObject({
      ok: true,
      item: {
        urls: ['https://demo.test', 'https://app.demo.test'],
        totpSecret: 'JBSWY3DPEHPK3PXP',
        folder: 'Work/Email',
        favorite: true
      }
    })
  })

  it('explains an invalid card', () => {
    const item = applyField(applyField(emptyItem('card'), 'title', 'Card'), 'number', '12')
    const result = readyToSave(item)
    expect(!result.ok && result.reason).toMatch(/card number/)
  })

  it('saves a card with only its last four digits, or with no number', () => {
    const titled = applyField(emptyItem('card'), 'title', 'Card')
    expect(readyToSave(applyField(titled, 'number', '4242')).ok).toBe(true)
    expect(readyToSave(applyField(titled, 'number', '')).ok).toBe(true)
  })

  it('gives a general reason for other invalid items', () => {
    const item = { ...applyField(emptyItem('login'), 'title', 'x'), urls: [3] } as never
    expect(readyToSave(item)).toEqual({ ok: false, reason: 'Some fields are not valid.' })
  })
})
