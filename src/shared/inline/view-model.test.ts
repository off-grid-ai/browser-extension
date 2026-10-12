import { describe, expect, it } from 'vitest'
import {
  headingFor,
  iconRect,
  listRect,
  noticeFor,
  saveOfferText,
  SUGGEST_COPY,
  SAVE_COPY
} from './view-model'

describe('iconRect', () => {
  it('sits inside the right edge, centred', () => {
    expect(iconRect({ left: 100, top: 50, width: 300, height: 40 })).toEqual({
      left: 372,
      top: 60,
      width: 20,
      height: 20
    })
  })

  it('skips fields too small to carry it', () => {
    expect(iconRect({ left: 0, top: 0, width: 40, height: 40 })).toBeNull()
    expect(iconRect({ left: 0, top: 0, width: 300, height: 10 })).toBeNull()
  })
})

describe('listRect', () => {
  const field = { left: 10, top: 100, width: 200, height: 40 }
  it('opens below the field, at least 280 wide', () => {
    expect(listRect(field, 800, 200)).toEqual({ left: 10, top: 144, width: 280, height: 200 })
  })
  it('opens above when there is no room below', () => {
    expect(listRect({ ...field, top: 700 }, 800, 200).top).toBe(496)
  })
})

describe('noticeFor', () => {
  it('stays quiet when there are accounts to list', () => {
    expect(
      noticeFor({
        state: 'ready',
        site: 'a.test',
        accounts: [{ uuid: 'u', title: 't', username: 'n' }]
      })
    ).toBeNull()
  })

  it('offers unlock when locked, and words every other state', () => {
    expect(noticeFor({ state: 'locked' })).toEqual({
      text: 'Your Off Grid AI vault is locked.',
      action: 'unlock'
    })
    for (const state of [
      'not_paired',
      'not_initialized',
      'pro_required',
      'vault_unavailable',
      'desktop_unavailable',
      'unreachable'
    ] as const) {
      expect(noticeFor({ state })?.text).toMatch(/Off Grid AI/)
    }
    expect(noticeFor({ state: 'ready', site: 'a.test', accounts: [] })?.text).toMatch(/a\.test/)
  })
})

describe('headingFor', () => {
  it('invites filtering only when there is more than one', () => {
    expect(headingFor(3)).toBe('3 saved logins. Type to filter')
    expect(headingFor(1)).toBe('Saved login')
  })
})

describe('the suggested password and save offer wording', () => {
  it('asks to save in plain words, naming the account when there is one', () => {
    expect(saveOfferText({ site: 'shop.test', username: 'sam@offgrid.test' })).toBe(
      'Save this password for sam@offgrid.test on shop.test to your Off Grid AI vault?'
    )
    expect(saveOfferText({ site: '', username: '' })).toBe(
      'Save this password on this site to your Off Grid AI vault?'
    )
  })

  it('asks to update when the saved password for the account is different', () => {
    expect(saveOfferText({ site: 'shop.test', username: 'sam@offgrid.test', update: true })).toBe(
      'Update the saved password for sam@offgrid.test on shop.test in your Off Grid AI vault?'
    )
  })

  it('uses no em dashes anywhere', () => {
    const all = [...Object.values(SUGGEST_COPY), ...Object.values(SAVE_COPY)]
    for (const text of all) {
      expect(text).not.toMatch(/\u2014/)
    }
  })
})
