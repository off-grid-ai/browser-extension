// @vitest-environment jsdom
// Formatted Replace in a Gmail-like contenteditable. jsdom has no editing commands, so
// execCommand is faked as a browser's: insertHTML replaces the selection with the markup and
// joins the undo stack; undo puts the box back.
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { readRichText } from '@shared/writing/rich-text'
import { adapterFor } from './scribe-fields'
import { readFormatted, writeFormatted, writeFormattedAll } from '@shared/writing/formatted'
import { toMarkdown } from '@shared/writing/markdown'
import { createFixHistory } from './scribe-undo'

let stack: Array<{ el: HTMLElement; html: string }> = []

beforeAll(() => {
  document.execCommand = ((command: string, _ui?: boolean, value = '') => {
    const el = document.querySelector<HTMLElement>('[contenteditable]')!
    if (command === 'insertHTML') {
      stack.push({ el, html: el.innerHTML })
      const range = document.getSelection()!.getRangeAt(0)
      range.deleteContents()
      range.insertNode(range.createContextualFragment(value))
      return true
    }
    if (command === 'undo') {
      const last = stack.pop()
      if (last) {
        last.el.innerHTML = last.html
      }
      return Boolean(last)
    }
    return false
  }) as typeof document.execCommand
})

afterEach(() => {
  stack = []
  document.body.innerHTML = ''
})

const LIST = `<div>Plan:</div><ul><li><i>Scope:</i> billing fix</li><li><i>Owner:</i> Sam</li><li><i>When:</i> Friday</li></ul><div>Thanks</div>`

const compose = (html: string) => {
  document.body.innerHTML = `<div contenteditable="true">${html}</div>`
  return document.querySelector<HTMLElement>('[contenteditable]')!
}

const spanOf = (el: HTMLElement, from: string, to: string) => {
  const text = readRichText(el).text
  return [text.indexOf(from), text.indexOf(to) + to.length] as const
}

describe('formatted rewrite of a Gmail list', () => {
  it('reads the selected items as Markdown, grown to whole items, labels italic', () => {
    const el = compose(LIST)
    const [start, end] = spanOf(el, 'billing', 'Friday')
    const got = readFormatted(el, start, end)!
    expect(got.markdown).toBe('- *Scope:* billing fix\n- *Owner:* Sam\n- *When:* Friday')
    expect(readRichText(el).text.slice(got.start, got.end)).toBe(
      'Scope: billing fix\nOwner: Sam\nWhen: Friday'
    )
  })

  it('Replace keeps a list with the same number of items, labels still italic', () => {
    const el = compose(LIST)
    const [start, end] = spanOf(el, 'Scope', 'Friday')
    const md = '- *Scope:* the billing fix\n- *Owner:* Sam Lee\n- *When:* this Friday'
    expect(writeFormatted(el, { start: start, end: end }, md)).toBe(true)
    expect(el.querySelectorAll('ul > li')).toHaveLength(3)
    expect(el.querySelectorAll('ul ul, li li')).toHaveLength(0)
    expect(Array.from(el.querySelectorAll('li > em'), (e) => e.textContent)).toEqual([
      'Scope:',
      'Owner:',
      'When:'
    ])
    expect(el.textContent).toContain('this Friday')
    expect(el.querySelector('div')?.textContent).toBe('Plan:')
  })

  it('rewrites one item in place, inside that item, without a list in a list', () => {
    const el = compose(LIST)
    const [start, end] = spanOf(el, 'Sam', 'Sam')
    const got = readFormatted(el, start, end)!
    expect(got.markdown).toBe('*Owner:* Sam')
    expect(writeFormatted(el, { start: got.start, end: got.end }, '- *Owner:* Sam Lee')).toBe(true)
    expect(el.querySelectorAll('ul > li')).toHaveLength(3)
    expect(el.querySelectorAll('li')[1]!.innerHTML).toBe('<em>Owner:</em> Sam Lee')
  })

  it('rewrites one line of text in place, keeping it one line', () => {
    const el = compose('<div>First line here.</div><div>Second <b>bold</b> line.</div>')
    const [start, end] = spanOf(el, 'Second', 'line.')
    expect(readFormatted(el, start, end)?.markdown).toBe('Second **bold** line.')
    expect(writeFormatted(el, { start: start, end: end }, 'A **better** second line.')).toBe(true)
    expect(el.children).toHaveLength(2)
    expect(el.children[1]!.innerHTML).toBe('A <strong>better</strong> second line.')
  })

  it('undo restores the original HTML exactly', () => {
    const el = compose(LIST)
    const before = el.innerHTML
    const field = adapterFor(el, 'rich', () => document.body)
    const history = createFixHistory()
    const [start, end] = spanOf(el, 'Scope', 'Friday')
    const was = field.text().slice(start, end)
    expect(
      writeFormatted(
        el,
        { start: start, end: end },
        '- *Scope:* new\n- *Owner:* new\n- *When:* new'
      )
    ).toBe(true)
    history.record({ field, start, before: was, after: field.text().slice(start, start + 33) })

    const e = new KeyboardEvent('keydown', { key: 'z', metaKey: true, cancelable: true })
    Object.defineProperty(e, 'target', { value: el.querySelector('li')! })
    expect(history.onKey(e, true)).toBe(true)
    expect(el.innerHTML).toBe(before)
  })

  it('is null for a span outside the box', () => {
    const el = compose(LIST)
    expect(readFormatted(el, 500, 600)).toBeNull()
    expect(writeFormatted(el, { start: 500, end: 600 }, 'x')).toBe(false)
  })
})

describe("the side panel's rewrite of the whole field", () => {
  it('goes back formatted: the list keeps its items and italic labels, and undo restores the HTML', () => {
    const el = compose(LIST)
    const before = el.innerHTML
    const md = toMarkdown(el)
    expect(md).toBe('Plan:\n- *Scope:* billing fix\n- *Owner:* Sam\n- *When:* Friday\n\nThanks')

    const rewritten = md.replace('billing fix', 'the billing fix').replace('Friday', 'this Friday')
    expect(writeFormattedAll(el, rewritten)).toBe(true)
    expect(el.querySelectorAll('ul > li')).toHaveLength(3)
    expect(Array.from(el.querySelectorAll('li > em'), (e) => e.textContent)).toEqual([
      'Scope:',
      'Owner:',
      'When:'
    ])
    expect(toMarkdown(el)).toBe(rewritten)

    document.execCommand('undo')
    expect(el.innerHTML).toBe(before)
  })
})
