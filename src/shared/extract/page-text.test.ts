// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { MAX_PAGE_TEXT_CHARS } from '../bridge/chat'
import { extractPage, normalizeWhitespace, pickContentRoot } from './page-text'

// jsdom rather than a hand-rolled fake Document: extraction is entirely about real DOM
// behaviour (cloneNode, querySelectorAll, textContent), and a fake would let a wrong
// assumption pass. See CLAUDE.md "Integration tests over mocks".

function docFrom(html: string): Document {
  const parser = new DOMParser()
  return parser.parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html')
}

describe('normalizeWhitespace', () => {
  it('collapses horizontal runs', () => {
    expect(normalizeWhitespace('a    b\t\tc')).toBe('a b c')
  })

  it('collapses non-breaking spaces, which sites use liberally', () => {
    expect(normalizeWhitespace('a  b')).toBe('a b')
  })

  it('keeps paragraph breaks but caps them at one blank line', () => {
    expect(normalizeWhitespace('para one\n\n\n\npara two')).toBe('para one\n\npara two')
  })

  it('normalizes CRLF', () => {
    expect(normalizeWhitespace('a\r\nb')).toBe('a\nb')
  })

  it('trims the result', () => {
    expect(normalizeWhitespace('\n\n  text  \n\n')).toBe('text')
  })
})

describe('pickContentRoot', () => {
  it('prefers article when it holds real content', () => {
    const doc = docFrom(`<article>${'content '.repeat(40)}</article><div>sidebar</div>`)
    expect(pickContentRoot(doc)?.tagName).toBe('ARTICLE')
  })

  it('ignores a near-empty article wrapper and falls back to the body', () => {
    // Real pattern: a teaser in <article> with the actual text elsewhere. Trusting the
    // tag blindly would send the model 12 words instead of the page.
    const doc = docFrom(`<article>Teaser</article><div>${'real content '.repeat(50)}</div>`)
    expect(pickContentRoot(doc)?.tagName).toBe('BODY')
  })

  it('falls back to main when there is no article', () => {
    const doc = docFrom(`<main>${'content '.repeat(40)}</main>`)
    expect(pickContentRoot(doc)?.tagName).toBe('MAIN')
  })
})

describe('extractPage', () => {
  it('returns the readable text', () => {
    const doc = docFrom('<div><p>First para.</p><p>Second para.</p></div>')
    expect(extractPage(doc).text).toContain('First para.')
    expect(extractPage(doc).text).toContain('Second para.')
  })

  it.each([
    ['script', '<script>alert(1)</script>'],
    ['style', '<style>.a{color:red}</style>'],
    ['nav', '<nav>Home About Contact</nav>'],
    ['footer', '<footer>Copyright 2026</footer>'],
    ['aside', '<aside>Related links</aside>'],
    ['a form', '<form><label>Email</label></form>'],
    ['aria-hidden content', '<div aria-hidden="true">decorative</div>'],
    ['a hidden element', '<div hidden>hidden text</div>'],
    ['a navigation role', '<div role="navigation">Menu</div>']
  ])('strips %s', (_label, markup) => {
    const doc = docFrom(`${markup}<div><p>Real content here.</p></div>`)
    const { text } = extractPage(doc)
    expect(text).toContain('Real content here.')
    expect(text).not.toMatch(
      /alert|color:red|Home About|Copyright|Related|Email|decorative|hidden text|Menu/
    )
  })

  it('does NOT mutate the live document', () => {
    // Extraction runs against the page the user is reading. Stripping in place would
    // visibly destroy it — the clone is not an optimization, it is the whole contract.
    const doc = docFrom('<nav>Menu</nav><p>Body text.</p>')
    extractPage(doc)
    expect(doc.querySelector('nav')).not.toBeNull()
    expect(doc.body.textContent).toContain('Menu')
  })

  it('carries the title and url', () => {
    const doc = docFrom('<p>text</p>')
    doc.title = 'A Page'
    expect(extractPage(doc).title).toBe('A Page')
    expect(typeof extractPage(doc).url).toBe('string')
  })

  it('reports truncation through to the caller', () => {
    const doc = docFrom(`<p>${'x'.repeat(MAX_PAGE_TEXT_CHARS + 1)}</p>`)
    expect(extractPage(doc)).toMatchObject({
      text: 'x'.repeat(MAX_PAGE_TEXT_CHARS),
      truncated: true
    })
  })

  it('returns empty text for a page with nothing readable, without throwing', () => {
    const doc = docFrom('<script>var a=1</script>')
    expect(extractPage(doc).text).toBe('')
  })
})

it('keeps page text above the former context cap', () => {
  const text = 'x'.repeat(30_000)
  expect(extractPage(docFrom(`<p>${text}</p>`))).toMatchObject({ text, truncated: false })
})
