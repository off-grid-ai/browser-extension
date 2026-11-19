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
        showGenerationDetails: true
      })
    ).toEqual({
      enterToSend: false,
      theme: 'light',
      showGenerationDetails: true
    })
  })

  it('keeps a shipped language and drops anything else, so the browser language is used', () => {
    expect(parsePrefs({ language: 'de' }).language).toBe('de')
    expect(parsePrefs({ language: 'ko' })).not.toHaveProperty('language')
    expect(parsePrefs({ language: 3 })).not.toHaveProperty('language')
    // Browser language in Settings clears the pick.
    expect(updatePrefs(parsePrefs({ language: 'ja' }), { language: undefined })).not.toHaveProperty(
      'language'
    )
  })

  it('hides generation details unless turned on, as the desktop does', () => {
    expect(parsePrefs({}).showGenerationDetails).toBe(false)
    expect(parsePrefs({ showGenerationDetails: 'yes' }).showGenerationDetails).toBe(false)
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
