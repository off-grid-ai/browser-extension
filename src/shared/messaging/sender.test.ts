import { describe, expect, it } from 'vitest'
import { isExtensionPage, isFramedPage, isPageFrame } from './sender'

const ID = 'abcdefghijklmnop'
const BASE = `chrome-extension://${ID}/`

describe('isExtensionPage', () => {
  it('accepts our panel and other extension pages', () => {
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

describe('isPageFrame', () => {
  it('accepts a web page frame in a tab, from our own content script', () => {
    expect(isPageFrame({ id: ID, url: 'https://github.com/login', tab: {} }, ID)).toBe(true)
  })

  it('refuses our own pages, another extension, a missing tab, and non-web urls', () => {
    expect(isPageFrame({ id: ID, url: `${BASE}sidepanel.html` }, ID)).toBe(false)
    expect(isPageFrame({ id: 'other', url: 'https://a.test/', tab: {} }, ID)).toBe(false)
    expect(isPageFrame({ id: ID, url: 'https://a.test/' }, ID)).toBe(false)
    expect(isPageFrame({ id: ID, url: 'file:///etc/passwd', tab: {} }, ID)).toBe(false)
  })
})

describe('isFramedPage', () => {
  const CARD = `${BASE}src/offer/index.html`

  it('accepts our framed page in a tab, with or without its ticket', () => {
    expect(isFramedPage({ id: ID, url: CARD, tab: {} }, ID, CARD)).toBe(true)
    expect(isFramedPage({ id: ID, url: `${CARD}#0f8b6a2e`, tab: {} }, ID, CARD)).toBe(true)
  })

  it('refuses the panel, another of our pages in a tab, a page frame and another extension', () => {
    expect(isFramedPage({ id: ID, url: CARD }, ID, CARD)).toBe(false)
    expect(
      isFramedPage({ id: ID, url: `${BASE}src/sidepanel/index.html`, tab: {} }, ID, CARD)
    ).toBe(false)
    expect(isFramedPage({ id: ID, url: `${CARD}.evil`, tab: {} }, ID, CARD)).toBe(false)
    expect(isFramedPage({ id: ID, url: 'https://shop.test/#x', tab: {} }, ID, CARD)).toBe(false)
    expect(isFramedPage({ id: 'other', url: CARD, tab: {} }, ID, CARD)).toBe(false)
  })
})
