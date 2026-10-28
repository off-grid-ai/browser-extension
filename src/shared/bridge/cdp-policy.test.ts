import { describe, expect, it } from 'vitest'
import { assertCdpAllowed, CDP_ALLOWED_METHODS, isWebPageUrl } from './cdp-policy'

describe('CDP policy', () => {
  it.each(CDP_ALLOWED_METHODS)('allows page-driving command %s', (method) => {
    expect(() => assertCdpAllowed(method, { url: 'https://page.test/' })).not.toThrow()
  })

  it.each([
    'Storage.getCookies',
    'Storage.setCookies',
    'Storage.clearDataForOrigin',
    'Network.getAllCookies',
    'Network.getCookies',
    'Network.setCookie',
    'Network.setCookies',
    'Network.deleteCookies',
    'Network.clearBrowserCookies',
    'Browser.getVersion',
    'Browser.setDownloadBehavior',
    'Browser.close',
    'SystemInfo.getInfo',
    'Target.createTarget',
    'Target.closeTarget',
    'Target.attachToBrowserTarget',
    'Page.navigateToHistoryEntry',
    'Page.close',
    'Unknown.command',
    'Page.unknown',
    'Runtime.unknown',
    'Network.unknown',
    'page.navigate',
    ''
  ])('refuses %s with no domain wildcard fallback', (method) => {
    expect(() => assertCdpAllowed(method, { url: 'https://page.test/', entryId: 1 })).toThrow(
      'not_allowed'
    )
  })

  it.each([
    'chrome://settings',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,hello',
    'chrome-extension://extension/page.html',
    'about:blank',
    '/relative',
    '',
    undefined,
    null,
    123,
    { toString: () => 'https://page.test/' }
  ])('refuses navigation to %s', (url) => {
    expect(isWebPageUrl(url)).toBe(false)
    expect(() => assertCdpAllowed('Page.navigate', { url })).toThrow('not_allowed')
  })

  it.each(['http://page.test/', 'https://page.test/'])('allows navigation to %s', (url) => {
    expect(isWebPageUrl(url)).toBe(true)
    expect(() => assertCdpAllowed('Page.navigate', { url })).not.toThrow()
  })
})

describe('answeredHere', () => {
  it('answers Page.bringToFront without Chrome, and sends everything else on', async () => {
    const { answeredHere, CDP_ALLOWED_METHODS } = await import('./cdp-policy')
    expect(answeredHere('Page.bringToFront')).toEqual({})
    // Still allowed, so a Desktop that asks gets an answer rather than a refusal.
    expect(CDP_ALLOWED_METHODS).toContain('Page.bringToFront')
    expect(CDP_ALLOWED_METHODS).toContain('Emulation.setFocusEmulationEnabled')
    for (const method of ['Page.captureScreenshot', 'Input.dispatchMouseEvent', 'toString']) {
      expect(answeredHere(method)).toBeNull()
    }
  })
})
