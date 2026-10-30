// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { editableRoot, isCanvasEditor, scribeField, scribeFieldKind } from './fields'

// jsdom has no isContentEditable; browsers do. This stands in for the browser's own rule.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      const owner = this.closest('[contenteditable]')
      return owner !== null && owner.getAttribute('contenteditable') !== 'false'
    }
  })
})

const at = (html: string, id = 'f') => {
  document.body.innerHTML = html
  return document.getElementById(id)
}

describe('scribeFieldKind', () => {
  it('checks a textarea and a text input as plain fields', () => {
    expect(scribeFieldKind(at('<textarea id="f"></textarea>'))).toBe('plain')
    expect(scribeFieldKind(at('<input id="f" type="text">'))).toBe('plain')
    expect(scribeFieldKind(at('<input id="f">'))).toBe('plain')
  })

  it('checks contenteditable and role=textbox editors as rich fields', () => {
    expect(scribeFieldKind(at('<div id="f" contenteditable="true">Hi</div>'))).toBe('rich')
    expect(scribeFieldKind(at('<div id="f" role="textbox" contenteditable="">Hi</div>'))).toBe(
      'rich'
    )
    expect(scribeFieldKind(at('<div contenteditable><p id="f">Hi</p></div>'))).toBe('rich')
  })

  it('never checks a password, card or one-time-code field', () => {
    expect(scribeFieldKind(at('<input id="f" type="password">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" autocomplete="cc-number">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" autocomplete="one-time-code">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" name="card_number">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" aria-label="CVV">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" inputmode="numeric">'))).toBeNull()
    expect(
      scribeFieldKind(at('<textarea id="f" autocomplete="new-password"></textarea>'))
    ).toBeNull()
  })

  it('leaves words that only contain a secret word alone', () => {
    expect(scribeFieldKind(at('<textarea id="f" name="discarded_pinned_notes"></textarea>'))).toBe(
      'plain'
    )
  })

  it('never checks code editors: Monaco, CodeMirror 5 and 6, Ace', () => {
    for (const cls of ['monaco-editor', 'CodeMirror', 'cm-editor', 'ace_editor']) {
      expect(
        scribeFieldKind(at(`<div class="${cls}"><div id="f" contenteditable="true">x</div></div>`))
      ).toBeNull()
      expect(
        scribeFieldKind(at(`<div class="${cls}"><textarea id="f"></textarea></div>`))
      ).toBeNull()
    }
  })

  it('skips boxes that hold queries, addresses or nothing typed', () => {
    expect(scribeFieldKind(at('<input id="f" type="search">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" type="email">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" role="combobox">'))).toBeNull()
    expect(scribeFieldKind(at('<form role="search"><input id="f"></form>'))).toBeNull()
    expect(scribeFieldKind(at('<textarea id="f" readonly></textarea>'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" disabled>'))).toBeNull()
    expect(scribeFieldKind(at('<div id="f">not editable</div>'))).toBeNull()
    expect(scribeFieldKind(null)).toBeNull()
  })
})

describe('scribeField', () => {
  it('attaches to the editable root, not the paragraph that got focus', () => {
    const p = at('<div id="root" contenteditable="true"><p id="f">Hi</p></div>')
    expect(scribeField(p)?.el.id).toBe('root')
    expect(editableRoot(p!)?.id).toBe('root')
  })

  it('attaches to a plain field itself', () => {
    const t = at('<textarea id="f"></textarea>')
    expect(scribeField(t)).toEqual({ el: t, kind: 'plain' })
    expect(scribeField(at('<input id="f" type="password">'))).toBeNull()
  })
})

describe('isCanvasEditor', () => {
  it('names Google Docs and Slides, where text is drawn on a canvas', () => {
    expect(isCanvasEditor('https://docs.google.com/document/d/abc/edit')).toBe(true)
    expect(isCanvasEditor('https://docs.google.com/presentation/d/abc/edit')).toBe(true)
    expect(isCanvasEditor('https://docs.google.com/forms/d/abc')).toBe(false)
    expect(isCanvasEditor('https://mail.google.com/')).toBe(false)
    expect(isCanvasEditor('not a url')).toBe(false)
  })
})
