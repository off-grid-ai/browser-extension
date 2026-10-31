// @vitest-environment jsdom
// Undo of Scribe's own fix in a jsdom contenteditable. jsdom has no editing commands, so
// execCommand is faked as a browser's: insertText types and joins the undo stack; undo pops it.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { adapterFor } from './scribe-fields'
import { paragraphAt } from '@shared/writing/paragraph'
import { createFixHistory, historyKey } from './scribe-undo'

let stack: Array<{ el: HTMLElement; html: string }> = []
let nativeUndo = true

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      return this.closest('[contenteditable="true"]') !== null
    }
  })
  document.execCommand = ((command: string, _ui?: boolean, text = '') => {
    const el = document.activeElement as HTMLElement
    if (command === 'insertText') {
      stack.push({ el, html: el.innerHTML })
      const range = document.getSelection()!.getRangeAt(0)
      range.deleteContents()
      range.insertNode(document.createTextNode(text))
      el.normalize()
      return true
    }
    if (command === 'undo' && nativeUndo) {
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
  nativeUndo = true
  document.body.innerHTML = ''
})

const editor = (html: string) => {
  const el = document.body.appendChild(document.createElement('div'))
  el.setAttribute('contenteditable', 'true')
  el.innerHTML = html
  return el
}

const press = (el: HTMLElement, init: KeyboardEventInit) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  Object.defineProperty(e, 'target', { value: el })
  return e
}

function fixed(html: string) {
  const el = editor(html)
  const field = adapterFor(el, 'rich', () => document.body)
  const history = createFixHistory()
  const start = field.text().indexOf('recieve')
  expect(field.replace(start, start + 7, 'receive')).toBe(true)
  history.record({ field, start, before: 'recieve', after: 'receive' })
  return { el, field, history }
}

describe('historyKey', () => {
  it('reads Cmd+Z and Shift+Cmd+Z on a Mac, Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z elsewhere', () => {
    const k = (key: string, mods: Partial<KeyboardEventInit> = {}) => ({
      key,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      ...mods
    })
    expect(historyKey(k('z', { metaKey: true }), true)).toBe('undo')
    expect(historyKey(k('Z', { metaKey: true, shiftKey: true }), true)).toBe('redo')
    expect(historyKey(k('z', { ctrlKey: true }), false)).toBe('undo')
    expect(historyKey(k('y', { ctrlKey: true }), false)).toBe('redo')
    expect(historyKey(k('z', { ctrlKey: true }), true)).toBeNull()
    expect(historyKey(k('z', { metaKey: true, altKey: true }), true)).toBeNull()
    expect(historyKey(k('a', { metaKey: true }), true)).toBeNull()
  })
})

describe('createFixHistory', () => {
  it("reverts Scribe's fix on Cmd+Z, and the page's own handler never sees the key", () => {
    const { el, field, history } = fixed('<p>I will recieve it.</p>')
    const pageUndo = vi.fn()
    el.addEventListener('keydown', pageUndo)
    const e = press(el, { key: 'z', metaKey: true })

    expect(history.onKey(e, true)).toBe(true)
    expect(e.defaultPrevented).toBe(true)
    el.dispatchEvent(e)
    expect(pageUndo).not.toHaveBeenCalled()
    expect(field.text()).toBe('I will recieve it.\n')
  })

  it('types the original back when the browser has nothing to undo (an editor took it)', () => {
    const { el, field, history } = fixed('<p>I will recieve it.</p>')
    nativeUndo = false
    expect(history.onKey(press(el, { key: 'z', metaKey: true }), true)).toBe(true)
    expect(field.text()).toBe('I will recieve it.\n')
  })

  it('puts the fix back on redo', () => {
    const { el, field, history } = fixed('<p>I will recieve it.</p>')
    history.onKey(press(el, { key: 'z', metaKey: true }), true)
    nativeUndo = false
    expect(history.onKey(press(el, { key: 'z', metaKey: true, shiftKey: true }), true)).toBe(true)
    expect(field.text()).toBe('I will receive it.\n')
  })

  it('hands Cmd+Z back to the page once the person types, or for another box', () => {
    const { el, field, history } = fixed('<p>I will recieve it.</p>')
    const other = editor('<p>x</p>')
    expect(history.onKey(press(other, { key: 'z', metaKey: true }), true)).toBe(false)
    history.forget()
    const e = press(el, { key: 'z', metaKey: true })
    expect(history.onKey(e, true)).toBe(false)
    expect(e.defaultPrevented).toBe(false)
    expect(field.text()).toBe('I will receive it.\n')
  })

  it('leaves the key to the page when the fixed word was changed since', () => {
    const { el, field, history } = fixed('<p>I will recieve it.</p>')
    el.innerHTML = '<p>I will get it.</p>'
    expect(history.onKey(press(el, { key: 'z', metaKey: true }), true)).toBe(false)
    expect(field.text()).toBe('I will get it.\n')
  })
})

describe('Improve on a paragraph, then undo', () => {
  it('replaces only the paragraph under the caret, and Cmd+Z puts it back', () => {
    const el = editor(
      '<p>Hi Sam,</p><p>We shipped the fix. It is live now for all of the accounts we have.</p><p>Thanks</p>'
    )
    const field = adapterFor(el, 'rich', () => document.body)
    const history = createFixHistory()
    const text = field.text()
    const p = paragraphAt(text, text.indexOf('live'))!
    expect(p.text).toBe('We shipped the fix. It is live now for all of the accounts we have.')

    const better = 'The fix is live for every account.'
    expect(field.replace(p.start, p.end, better)).toBe(true)
    history.record({ field, start: p.start, before: p.text, after: better })
    expect(field.text()).toBe(`Hi Sam,\n${better}\nThanks\n`)

    expect(history.onKey(press(el, { key: 'z', metaKey: true }), true)).toBe(true)
    expect(field.text()).toBe(text)
  })
})
