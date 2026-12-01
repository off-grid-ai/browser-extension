import { describe, expect, it } from 'vitest'
import {
  followsDesktop,
  iconRect,
  listRect,
  noticeActionLabel,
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
      noticeFor({ state: 'ready', site: 'a.test', count: 2, ticket: crypto.randomUUID() })
    ).toBeNull()
  })

  it('gives every blocked state the vault line and its next step', () => {
    expect(noticeFor({ state: 'locked' })).toEqual({
      text: 'Your Off Grid AI vault is locked.',
      action: 'unlock'
    })
    const steps = {
      not_paired: 'pair',
      not_initialized: 'open-vault',
      pro_required: 'open-desktop',
      vault_unavailable: 'open-desktop',
      desktop_unavailable: 'open-desktop',
      unreachable: 'retry'
    } as const
    for (const [state, action] of Object.entries(steps)) {
      const notice = noticeFor({ state: state as keyof typeof steps })
      expect(notice?.text).toMatch(/Off Grid AI/)
      expect(notice?.action).toBe(action)
    }
  })

  it('with no saved login, names the site and opens the vault for it', () => {
    expect(noticeFor({ state: 'ready', site: 'a.test', count: 0 })).toEqual({
      text: 'No saved logins for a.test.',
      action: 'open-panel'
    })
    expect(noticeFor({ state: 'ready', site: '', count: 0 })?.text).toBe(
      'No saved logins for this site.'
    )
  })

  it('labels each button, naming Desktop where the step happens there', () => {
    expect(noticeActionLabel('unlock')).toBe('Unlock in Off Grid AI Desktop')
    expect(noticeActionLabel('open-panel')).toBe('Open vault')
    expect(noticeActionLabel('pair')).toBe('Open Off Grid AI')
    expect(noticeActionLabel('open-vault')).toBe('Open Vault in Desktop')
    expect(noticeActionLabel('retry')).toBe('Check again')
  })

  it('stays open and follows Desktop only for steps done there', () => {
    expect(
      ['unlock', 'open-vault', 'open-desktop'].every((a) => followsDesktop(a as 'unlock'))
    ).toBe(true)
    expect(followsDesktop('retry')).toBe(false)
    expect(followsDesktop('open-panel')).toBe(false)
    expect(followsDesktop('pair')).toBe(false)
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

  it('says to open Desktop first when it did not answer', () => {
    expect(saveOfferText({ site: 'shop.test', username: 'sam@offgrid.test', away: true })).toBe(
      'Open Off Grid AI Desktop to save this password for sam@offgrid.test on shop.test.'
    )
  })

  it('uses no em dashes anywhere', () => {
    const all = [...Object.values(SUGGEST_COPY), ...Object.values(SAVE_COPY)]
    for (const text of all) {
      expect(text).not.toMatch(/\u2014/)
    }
  })
})
