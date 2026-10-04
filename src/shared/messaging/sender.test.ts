import { describe, expect, it } from 'vitest'
import { isExtensionPage } from './sender'

const ID = 'abcdefghijklmnop'
const BASE = `chrome-extension://${ID}/`

describe('isExtensionPage', () => {
  it('accepts our panel and popup', () => {
    expect(isExtensionPage({ id: ID, url: `${BASE}sidepanel.html` }, ID, BASE)).toBe(true)
    expect(isExtensionPage({ id: ID, url: `${BASE}popup.html` }, ID, BASE)).toBe(true)
  })

  it('refuses a content script, even ours', () => {
    expect(isExtensionPage({ id: ID, url: 'https://example.test/' }, ID, BASE)).toBe(false)
  })

  it('accepts our page opened in a tab', () => {
    expect(isExtensionPage({ id: ID, url: `${BASE}sidepanel.html` }, ID, BASE)).toBe(true)
  })

  it('refuses another extension, a web page, or no url', () => {
    expect(isExtensionPage({ id: 'other', url: `${BASE}x.html` }, ID, BASE)).toBe(false)
    expect(isExtensionPage({ id: ID }, ID, BASE)).toBe(false)
    expect(isExtensionPage({ id: ID, url: 'https://evil.test/' }, ID, BASE)).toBe(false)
  })
})
