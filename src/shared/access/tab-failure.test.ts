import { describe, expect, it } from 'vitest'
import { classifyTabFailure, isBrowserPage } from './tab-failure'

describe('isBrowserPage', () => {
  it.each([
    'chrome://extensions',
    'brave://extensions',
    'brave://settings',
    'edge://settings',
    'opera://about',
    'vivaldi://settings',
    'arc://whatever',
    'about:blank',
    'chrome-extension://abc/page.html',
    'moz-extension://abc/page.html',
    'view-source:https://a.test',
    'https://chromewebstore.google.com/detail/x',
    'https://addons.mozilla.org/firefox/'
  ])('%s is off limits', (url) => {
    expect(isBrowserPage(url)).toBe(true)
  })

  it.each(['https://example.com', 'http://127.0.0.1:7878/', undefined, ''])(
    '%s is a website',
    (url) => {
      expect(isBrowserPage(url)).toBe(false)
    }
  )
})

describe('classifyTabFailure', () => {
  it('names a browser page as such, whatever the error said', () => {
    // The reported bug: brave://extensions said "no permission, click the toolbar icon".
    expect(classifyTabFailure('brave://extensions', new Error('Cannot access contents')).kind).toBe(
      'browser-page'
    )
  })

  it.each([
    'Cannot access contents of the page. Extension manifest must request permission to access the respective host.',
    'Missing host permission for the tab',
    'This page cannot be scripted due to an ExtensionsSettings policy.'
  ])('asks for access on "%s"', (msg) => {
    expect(classifyTabFailure(undefined, new Error(msg))).toEqual({
      kind: 'needs-access',
      message: 'Off Grid AI needs access to websites to read this page.'
    })
  })

  it('asks for a reload when the page did not answer', () => {
    expect(
      classifyTabFailure(
        'https://a.test',
        new Error('Could not establish connection. Receiving end does not exist.')
      ).kind
    ).toBe('reload')
  })

  it('never shows raw engine text: a known reason gets its line, anything else a plain one', () => {
    expect(classifyTabFailure('https://a.test', new Error('boom'))).toEqual({
      kind: 'other',
      message: 'Could not read this page. Reload the tab and try again.'
    })
    expect(classifyTabFailure('https://a.test', 'weird').message).toBe(
      'Could not read this page. Reload the tab and try again.'
    )
    expect(classifyTabFailure('https://a.test', new Error('ENOSPC: no space left')).message).toBe(
      'Not enough free space on this device.'
    )
  })
})
