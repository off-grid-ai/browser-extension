// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { focusedField, writableAt } from './focused'

// jsdom has no isContentEditable; browsers do. This stands in for the browser's own rule.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      return this.closest('[contenteditable="true"]') !== null
    }
  })
})

const focus = (html: string) => {
  document.body.innerHTML = html
  const el = document.getElementById('f') as HTMLElement
  el.tabIndex = 0
  el.focus()
  return el
}

describe('focusedField', () => {
  it('reads a focused textarea as plain text, with the site', () => {
    focus('<textarea id="f">Hi there</textarea>')
    expect(focusedField(document)).toEqual({ text: 'Hi there', site: 'localhost' })
  })

  it('reads a focused rich box with its Markdown, so the panel shows it formatted', () => {
    focus(
      '<div id="f" contenteditable="true"><div>Plan:</div><ul><li><i>Scope:</i> fix</li></ul></div>'
    )
    expect(focusedField(document)).toEqual({
      text: 'Plan:\nScope: fix\n',
      markdown: 'Plan:\n- *Scope:* fix',
      site: 'localhost'
    })
  })

  it('reads only the selection in a textarea, with its span', () => {
    const el = focus('<textarea id="f">Hi there, Sam</textarea>') as HTMLTextAreaElement
    el.setSelectionRange(3, 8)
    expect(focusedField(document)).toEqual({
      text: 'there',
      site: 'localhost',
      span: { start: 3, end: 8 }
    })
  })

  it('reads a selection in a box Scribe stays out of unasked: the person asked', () => {
    const el = focus(
      '<input id="f" aria-label="Rename" value="Q3 report draft">'
    ) as HTMLInputElement
    el.setSelectionRange(3, 9)
    expect(focusedField(document)).toEqual({
      text: 'report',
      site: 'localhost',
      span: { start: 3, end: 9 }
    })
  })

  it('reads a selection inside a list as its whole items, formatted, with their span', () => {
    const el = focus(
      `<div id="f" contenteditable="true"><div>What we do:</div><ul><li><i>Discovery:</i> We run workshops.</li><li><i>Build:</i> We ship.</li></ul><div>Thanks</div></div>`
    )
    const items = el.querySelectorAll('li')
    const range = document.createRange()
    range.setStart(items[0]!.lastChild!, 3)
    range.setEnd(items[1]!.lastChild!, 4)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    const got = focusedField(document)!
    expect(got.markdown).toBe('- *Discovery:* We run workshops.\n- *Build:* We ship.')
    expect(got.text).toBe('Discovery: We run workshops.\nBuild: We ship.')
    expect(got.span).toEqual({ start: 12, end: 12 + got.text.length })
  })

  it('reads the whole box when the selection is collapsed or only spaces', () => {
    const el = focus('<textarea id="f">Hi   there</textarea>') as HTMLTextAreaElement
    el.setSelectionRange(2, 5)
    expect(focusedField(document)).toEqual({ text: 'Hi   there', site: 'localhost' })
  })

  it('reads selected page text outside any box as not editable', () => {
    document.body.innerHTML = '<p id="p">A page someone is reading.</p>'
    const p = document.getElementById('p')!
    document.getSelection()!.selectAllChildren(p)
    expect(focusedField(document)).toEqual({
      text: 'A page someone is reading.',
      markdown: 'A page someone is reading.',
      site: 'localhost',
      editable: false
    })
  })

  it('reads selected list items on a page as a Markdown list, so a copy pastes as a list', () => {
    document.body.innerHTML =
      '<ul id="l"><li><em>Scope:</em> the fix</li><li>Ship on Friday</li></ul>'
    document.getSelection()!.selectAllChildren(document.getElementById('l')!)
    expect(focusedField(document)?.markdown).toBe('- *Scope:* the fix\n- Ship on Friday')
  })

  it('reads nothing from a secret field, or when no box has focus', () => {
    focus('<input id="f" type="password" value="secret">')
    expect(focusedField(document)).toBeNull()
    focus('<input id="f" aria-label="Card number" value="4242 4242">')
    expect(focusedField(document)).toBeNull()
    ;(document.activeElement as HTMLElement).blur()
    expect(focusedField(document)).toBeNull()
  })
})

describe('writableAt', () => {
  it('sends a result back to the box, over its selection when there is one', () => {
    const at = { tabId: 1, frameId: 0 }
    expect(writableAt({ text: 'a', site: 's' }, at)).toEqual({ target: at })
    expect(writableAt({ text: 'a', site: 's', span: { start: 1, end: 2 } }, at)).toEqual({
      target: at,
      span: { start: 1, end: 2 }
    })
    expect(writableAt({ text: 'a', site: 's', editable: false }, at)).toEqual({})
  })
})
