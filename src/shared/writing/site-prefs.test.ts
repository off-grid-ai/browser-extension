import { describe, expect, it } from 'vitest'
import { isOff, parseOffSites, siteKey, withSite } from './site-prefs'

describe('the per-site switch', () => {
  it('keys a site by its host name, only for web pages', () => {
    expect(siteKey('https://mail.google.com/mail/u/0/#inbox')).toBe('mail.google.com')
    expect(siteKey('http://localhost:3000/x')).toBe('localhost')
    expect(siteKey('chrome://extensions')).toBeNull()
    expect(siteKey('file:///tmp/a.html')).toBeNull()
    expect(siteKey('nonsense')).toBeNull()
  })

  it('turns a site off and back on, without touching the others', () => {
    const off = withSite(['github.com'], 'linkedin.com', true)
    expect(off).toEqual(['linkedin.com', 'github.com'])
    expect(isOff(off, 'linkedin.com')).toBe(true)
    const on = withSite(off, 'linkedin.com', false)
    expect(on).toEqual(['github.com'])
    expect(isOff(on, 'linkedin.com')).toBe(false)
    expect(withSite(['a.com'], 'a.com', true)).toEqual(['a.com'])
  })

  it('reads only host names from storage and caps the list', () => {
    expect(parseOffSites(['a.com', 3, null, 'x'.repeat(300)])).toEqual(['a.com'])
    expect(parseOffSites('a.com')).toEqual([])
    expect(parseOffSites(Array.from({ length: 600 }, (_, i) => `s${i}.com`))).toHaveLength(500)
  })
})
