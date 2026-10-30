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
