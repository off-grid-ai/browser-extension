// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { ISLAND, offsetOf, rangeFor, readRichText } from './rich-text'

const box = (html: string) => {
  document.body.innerHTML = `<div id="b" contenteditable="true">${html}</div>`
  return document.getElementById('b')!
}

describe('readRichText', () => {
  it('reads blocks and <br> as new lines, so two lines never join into one sentence', () => {
    expect(readRichText(box('<p>Hello there</p><p>Second line</p>')).text).toBe(
      'Hello there\nSecond line\n'
    )
    expect(readRichText(box('one<br>two')).text).toBe('one\ntwo')
  })

  it('keeps inline formatting as one run of text', () => {
    expect(readRichText(box('a <b>bold</b> <i>word</i>')).text).toBe('a bold word')
  })

  it('reads a non-editable island (a mention chip) as one placeholder character', () => {
    expect(readRichText(box('hi <span contenteditable="false">@Sam</span> there')).text).toBe(
      `hi ${ISLAND} there`
    )
  })
})

describe('rangeFor', () => {
  it('maps a flat-text span back to the DOM range it covers, across elements', () => {
    const rich = readRichText(box('the <b>teh</b> plan'))
    expect(rangeFor(rich, 4, 7)?.toString()).toBe('teh')
    expect(rangeFor(rich, 0, 11)?.toString()).toBe('the teh plan'.slice(0, 11))
  })

  it('maps a span in a later paragraph', () => {
    const rich = readRichText(box('<p>First</p><p>Secnod line</p>'))
    const start = rich.text.indexOf('Secnod')
    expect(rangeFor(rich, start, start + 6)?.toString()).toBe('Secnod')
  })

  it('is null for a span that starts on a separator we added', () => {
    const rich = readRichText(box('<p>a</p><p>b</p>'))
    expect(rangeFor(rich, 1, 2)).toBeNull()
  })
})

describe('offsetOf', () => {
  it('turns a caret in a text node into its flat-text offset', () => {
    const b = box('<p>one</p><p>two</p>')
    const rich = readRichText(b)
    const second = b.querySelectorAll('p')[1]!.firstChild!
    expect(offsetOf(rich, second, 1)).toBe(rich.text.indexOf('two') + 1)
    expect(offsetOf(rich, b, 0)).toBe(-1)
  })
})

// Gmail's compose body as it arrives: source indentation inside text nodes, inline formatting,
// a signature with a list and a table, and a quoted reply.
const GMAIL_COMPOSE = `<div dir="ltr">Hi Sam,
      <div>I will recieve the <b>teh</b> files
        tomorow.</div>
  <div><br></div>
  <div class="gmail_signature" data-smartmail="gmail_signature">
    <div><b>Ali</b> | CTO</div>
    <ul><li>Tell me what’s next,
      and we’ll get specific.</li></ul>
    <table><tr><td>Outcome-based,</td><td>in weeks</td><td>from day one</td></tr></table>
  </div>
  <div class="gmail_quote"><blockquote>On Monday you wrote: teh old txt</blockquote></div>
</div>`

describe('readRichText on a Gmail compose body', () => {
  it('reads what the person is writing, as drawn: no signature, no quote, no source spacing', () => {
    expect(readRichText(box(GMAIL_COMPOSE)).text).toBe(
      'Hi Sam,\nI will recieve the teh files tomorow.\n\n'
    )
  })

  it('keeps table cells and list items apart where they are read', () => {
    const text = readRichText(
      box(
        '<table><tr><td>Outcome-based,</td><td>in weeks</td></tr></table><ul><li>one</li><li>two</li></ul>'
      )
    ).text
    expect(text).toBe('Outcome-based,\nin weeks\none\ntwo\n')
  })

  it('maps words back to the DOM across collapsed source spacing', () => {
    const b = box(GMAIL_COMPOSE)
    const rich = readRichText(b)
    for (const word of ['recieve', 'teh', 'tomorow']) {
      const start = rich.text.indexOf(word)
      expect(rangeFor(rich, start, start + word.length)?.toString()).toBe(word)
    }
    // A span over a collapsed run covers the whole run in the DOM.
    const files = rich.text.indexOf('files tomorow')
    expect(
      rangeFor(rich, files, files + 13)
        ?.toString()
        .replace(/\s+/g, ' ')
    ).toBe('files tomorow')
  })

  it('keeps spaces as written where the page keeps them (pre-wrap editors)', () => {
    const b = box('<p style="white-space: pre-wrap">two  spaces\nkept</p>')
    expect(readRichText(b).text).toBe('two  spaces\nkept\n')
  })

  it('skips hidden text', () => {
    expect(readRichText(box('shown<span style="display:none"> hidden</span> too')).text).toBe(
      'shown\ntoo'
    )
  })

  it('finds a caret inside a collapsed run', () => {
    const b = box('a   b')
    const rich = readRichText(b)
    expect(rich.text).toBe('a b')
    expect(offsetOf(rich, b.firstChild!, 3)).toBe(2)
    expect(offsetOf(rich, b.firstChild!, 4)).toBe(2)
  })
})
