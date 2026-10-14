// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { makesHtmlElements } from './html-document'

const parse = (markup: string, type: DOMParserSupportedType) =>
  new DOMParser().parseFromString(markup, type)

describe('makesHtmlElements', () => {
  it('accepts an HTML page and an XHTML page', () => {
    expect(makesHtmlElements(document)).toBe(true)
    const xhtml = parse(
      '<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>',
      'application/xhtml+xml'
    )
    expect(makesHtmlElements(xhtml)).toBe(true)
  })

  it.each<[string, string, DOMParserSupportedType]>([
    ['an SVG file', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml'],
    ['an XML feed', '<rss><channel/></rss>', 'text/xml']
  ])('refuses %s, where attachShadow throws', (_name, markup, type) => {
    const doc = parse(markup, type)
    expect(makesHtmlElements(doc)).toBe(false)
    // The reported error, so a jsdom or browser change to this rule shows up here.
    expect(() => doc.createElement('offgrid-vault').attachShadow({ mode: 'closed' })).toThrow(
      'does not support attachShadow'
    )
  })
})
