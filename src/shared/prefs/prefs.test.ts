import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, parsePrefs, resolveTheme, updatePrefs } from './prefs'

describe('parsePrefs', () => {
  it.each([undefined, null, 'x', 3])('defaults for %j', (raw) => {
    expect(parsePrefs(raw)).toEqual(DEFAULT_PREFS)
  })

  it('keeps valid fields', () => {
    expect(
      parsePrefs({
        voice: 'af_heart',
        autoRead: true,
        speechRate: 1.25,
        enterToSend: false,
        theme: 'light',
        showGenerationDetails: true,
        offerToSave: false
      })
    ).toEqual({
      enterToSend: false,
      theme: 'light',
      showGenerationDetails: true,
      offerToSave: false,
      features: DEFAULT_PREFS.features
    })
  })

  it('keeps every feature on unless switched off', () => {
    expect(parsePrefs({}).features).toEqual(DEFAULT_PREFS.features)
    expect(Object.values(DEFAULT_PREFS.features).every((on) => on)).toBe(true)
    expect(parsePrefs({ features: { vault: 'no', scribe: 0 } }).features).toEqual(
      DEFAULT_PREFS.features
    )
    expect(parsePrefs({ features: { vault: false } }).features).toEqual({
      dictation: true,
      vault: false,
      scribe: true,
      assistant: true
    })
    expect(parsePrefs({ features: { dictation: false, assistant: false } }).features).toEqual({
      dictation: false,
      vault: true,
      scribe: true,
      assistant: false
    })
    expect(
      updatePrefs(DEFAULT_PREFS, { features: { ...DEFAULT_PREFS.features, scribe: false } })
        .features.scribe
    ).toBe(false)
  })

  it('hides generation details unless turned on, as the desktop does', () => {
    expect(parsePrefs({}).showGenerationDetails).toBe(false)
    expect(parsePrefs({ showGenerationDetails: 'yes' }).showGenerationDetails).toBe(false)
  })

  it('keeps a picked language only when the extension ships it', () => {
    expect(parsePrefs({ language: 'de' }).language).toBe('de')
    expect(parsePrefs({}).language).toBeUndefined()
    expect(parsePrefs({ language: 'xx' }).language).toBeUndefined()
    expect(parsePrefs({ language: 7 }).language).toBeUndefined()
  })

  it('goes back to the browser language when the pick is cleared', () => {
    const picked = updatePrefs(DEFAULT_PREFS, { language: 'ta' })
    expect(picked.language).toBe('ta')
    expect(updatePrefs(picked, { language: '' })).toEqual(DEFAULT_PREFS)
  })

  it('falls back per field on bad values', () => {
    expect(
      parsePrefs({
        voice: '',
        autoRead: 'yes',
        speechRate: 9,
        enterToSend: 1,
        theme: 'sepia'
      })
    ).toEqual(DEFAULT_PREFS)
  })
})

describe('updatePrefs', () => {
  it('merges a change', () => {
    expect(updatePrefs(DEFAULT_PREFS, { enterToSend: false }).enterToSend).toBe(false)
  })
})

describe('resolveTheme', () => {
  it('follows the system only in system mode', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})
