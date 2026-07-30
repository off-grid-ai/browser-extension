// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { extractPage, normalizeWhitespace, pickContentRoot, truncateToBudget } from './page-text'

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

describe('truncateToBudget', () => {
  it('leaves text under budget alone', () => {
    expect(truncateToBudget('short', 100)).toEqual({ text: 'short', truncated: false })
  })

  it('reports truncation when it cuts', () => {
    const { truncated } = truncateToBudget('a'.repeat(200), 50)
    expect(truncated).toBe(true)
  })

  it('cuts on a paragraph break when one is available late in the window', () => {
    const text = `${'a'.repeat(60)}\n\n${'b'.repeat(60)}`
    const { text: out } = truncateToBudget(text, 70)
    expect(out).toBe('a'.repeat(60))
  })

  it('cuts on a sentence end when there is no paragraph break', () => {
    const text = `${'a'.repeat(58)}. ${'b'.repeat(60)}`
    const { text: out } = truncateToBudget(text, 70)
    expect(out).toBe(`${'a'.repeat(58)}.`)
  })

  it('never splits a word when a space is available', () => {
    const text = `${'word '.repeat(20)}`
    const { text: out } = truncateToBudget(text, 42)
    expect(out.endsWith('word')).toBe(true)
  })

  it('hard-cuts text with no boundaries rather than returning nothing', () => {
    // Minified content or CJK without spaces. Returning '' here would silently drop the
    // page and look like an extraction failure.
    const { text: out, truncated } = truncateToBudget('あ'.repeat(200), 50)
    expect(out).toHaveLength(50)
    expect(truncated).toBe(true)
  })

  it('handles a zero budget without throwing', () => {
    expect(truncateToBudget('text', 0)).toEqual({ text: '', truncated: true })
    expect(truncateToBudget('', 0)).toEqual({ text: '', truncated: false })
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
    const doc = docFrom(`<p>${'word '.repeat(500)}</p>`)
    expect(extractPage(doc, 100).truncated).toBe(true)
    expect(extractPage(doc, 100).text.length).toBeLessThanOrEqual(100)
  })

  it('returns empty text for a page with nothing readable, without throwing', () => {
    const doc = docFrom('<script>var a=1</script>')
    expect(extractPage(doc).text).toBe('')
  })
})
