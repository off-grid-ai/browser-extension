// Page → text.
//
// Takes a Document and returns readable text. Pure in the sense that matters here: it
// touches no extension API and no global, so it runs in jsdom under vitest rather than
// only inside a real tab. The content script hands it `document` and forwards the result.
//
// Deliberately NOT a full Readability port. A model does not need byline detection or
// paragraph scoring — it needs the words, in order, without the navigation. Keeping this
// small keeps the injected bundle small, and every rule here is one we can test.

/** Elements whose text is never content. */
const STRIP_SELECTORS = [
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'canvas',
  'iframe',
  'nav',
  'header',
  'footer',
  'aside',
  'form',
  '[aria-hidden="true"]',
  '[hidden]',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="complementary"]',
  '[role="search"]'
].join(',')

/** Containers that usually hold the real article, best first. */
const CONTENT_SELECTORS = ['article', 'main', '[role="main"]', '#content', '.content']

export interface ExtractedPage {
  readonly title: string
  readonly url: string
  readonly text: string
  /** True when the text was cut to fit the budget. */
  readonly truncated: boolean
}

/**
 * Collapse runs of whitespace without destroying paragraph structure.
 *
 * Blank-line separation is kept because it is the only signal of where one block ends and
 * the next begins once tags are gone, and a model reads a wall of text noticeably worse.
 */
export function normalizeWhitespace(raw: string): string {
  return (
    raw
      .replace(/\r\n?/g, '\n')
      // \u00a0 (non-breaking space) written as an escape rather than a literal: sites use it
      // liberally, and as a raw character it is invisible in review and trips
      // no-irregular-whitespace.
      .replace(/[ \t\u00a0]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  )
}

/**
 * Cut text to a character budget on a boundary, never mid-word.
 *
 * Character budget rather than tokens: a real tokenizer is a large dependency for a
 * guardrail whose only job is to keep a 200-page document from blowing the context window.
 * ~4 chars/token is the standard approximation and it errs on the safe side.
 */
export function truncateToBudget(
  text: string,
  maxChars: number
): { text: string; truncated: boolean } {
  if (maxChars <= 0) {
    return { text: '', truncated: text.length > 0 }
  }
  if (text.length <= maxChars) {
    return { text, truncated: false }
  }

  const window = text.slice(0, maxChars)
  // Prefer a paragraph break, then a sentence end, then a space. Falling back to a hard
  // cut only when the text has no boundaries at all (minified content, CJK without spaces).
  const breakAt = Math.max(
    window.lastIndexOf('\n\n'),
    window.lastIndexOf('. '),
    window.lastIndexOf(' ')
  )
  const cut = breakAt > maxChars * 0.5 ? breakAt : maxChars
  return { text: window.slice(0, cut).trim(), truncated: true }
}

/** Pick the element most likely to hold the article, falling back to the body. */
export function pickContentRoot(doc: Document): Element | null {
  for (const selector of CONTENT_SELECTORS) {
    const found = doc.querySelector(selector)
    // A matched <article> that is nearly empty is worse than the body — some sites wrap
    // a teaser in <article> and put the real text elsewhere.
    if (found && (found.textContent ?? '').trim().length > 200) {
      return found
    }
  }
  return doc.body ?? null
}

/**
 * Extract readable text from a document.
 *
 * `maxChars` defaults to a conservative budget; the caller can raise it when the user has
 * a long-context model active.
 */
export function extractPage(doc: Document, maxChars = 24000): ExtractedPage {
  const root = pickContentRoot(doc)
  const title = (doc.title ?? '').trim()
  const url = doc.location?.href ?? ''

  if (!root) {
    return { title, url, text: '', truncated: false }
  }

  // Clone before stripping: this must never mutate the live page the user is reading.
  const clone = root.cloneNode(true) as Element
  for (const el of Array.from(clone.querySelectorAll(STRIP_SELECTORS))) {
    el.remove()
  }

  const normalized = normalizeWhitespace(clone.textContent ?? '')
  const { text, truncated } = truncateToBudget(normalized, maxChars)

  return { title, url, text, truncated }
}
