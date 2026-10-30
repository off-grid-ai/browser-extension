import { describe, expect, it } from 'vitest'
import { badgeStateFor, glyphTone } from './badge'

const base = { count: 3, modelLoading: false, site: 'mail.example.com' }

describe('badgeStateFor', () => {
  it('shows the count when on, or the download while the grammar model loads', () => {
    expect(badgeStateFor({ ...base, state: { state: 'on', allSites: true } })).toEqual({
      kind: 'ready',
      count: 3
    })
    expect(
      badgeStateFor({ ...base, modelLoading: true, state: { state: 'on', allSites: true } })
    ).toEqual({ kind: 'model-loading' })
  })

  it('says Off Grid is not running, with its next step, when the desktop is away', () => {
    expect(badgeStateFor({ ...base, state: { state: 'away', reason: 'offline' } })).toEqual({
      kind: 'desktop-offline'
    })
    expect(badgeStateFor({ ...base, state: { state: 'away', reason: 'not_paired' } })).toEqual({
      kind: 'desktop-offline'
    })
  })

  it('draws no badge without Pro, or before the state is known', () => {
    expect(badgeStateFor({ ...base, state: { state: 'away', reason: 'pro_required' } })).toBeNull()
    expect(badgeStateFor({ ...base, state: null })).toBeNull()
  })

  it('names the site when Scribe is off there, so it can be turned back on', () => {
    expect(badgeStateFor({ ...base, state: { state: 'off' } })).toEqual({
      kind: 'off',
      site: 'mail.example.com'
    })
  })
})

describe('glyphTone', () => {
  it("keeps the library's tones and reads hesitant as neutral", () => {
    expect(glyphTone('harsh')).toBe('harsh')
    expect(glyphTone('hesitant')).toBe('neutral')
    expect(glyphTone(undefined)).toBeUndefined()
  })
})
