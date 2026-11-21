// @vitest-environment jsdom
// The panel's language: the pick, else the browser's language, else English, with the real catalogs. The
// browser's language (navigator.languages) is the boundary, faked.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { setCatalog, t, TRANSLATED_LOCALES } from '@offgrid/i18n'
import { applyPanelLanguage, browserLanguages } from './app-language'

function browserSpeaks(languages: string[], language = languages[0] ?? '') {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages)
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(language)
}

afterEach(() => {
  vi.restoreAllMocks()
  setCatalog('en', null)
})

describe('the panel language', () => {
  it('follows the browser, so a Spanish browser shows Spanish', async () => {
    browserSpeaks(['es-MX', 'en'])
    expect((await applyPanelLanguage()).code).toBe('es')
    expect(t('Browser language')).toBe('Idioma del navegador')
    expect(document.documentElement.lang).toBe('es-419')
  })

  it('a pick wins over the browser', async () => {
    browserSpeaks(['es-MX'])
    expect((await applyPanelLanguage('tr')).code).toBe('tr')
    expect(t('Language')).toBe('Dil')
  })

  it('a language we do not ship is English, as written', async () => {
    browserSpeaks(['ko-KR'])
    expect((await applyPanelLanguage()).code).toBe('en')
    expect(t('Browser language')).toBe('Browser language')
  })

  it('with no language list it reads the one language', () => {
    browserSpeaks([], 'id-ID')
    expect(browserLanguages()).toEqual(['id-ID'])
  })

  it.each(TRANSLATED_LOCALES.map((locale) => [locale.code]))(
    '%s ships with its own words',
    async (code) => {
      expect((await applyPanelLanguage(code)).code).toBe(code)
      expect(t('Browser language')).not.toBe('Browser language')
    }
  )
})
