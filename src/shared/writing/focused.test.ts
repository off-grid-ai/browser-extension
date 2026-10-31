// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { focusedField } from './focused'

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

  it('reads nothing from a password field, or when no box has focus', () => {
    focus('<input id="f" type="password" value="secret">')
    expect(focusedField(document)).toBeNull()
    ;(document.activeElement as HTMLElement).blur()
    expect(focusedField(document)).toBeNull()
  })
})
