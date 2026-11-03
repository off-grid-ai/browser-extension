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

/** Lay the element out at a size, as a browser would; jsdom draws nothing. */
const sized = (el: HTMLElement | null, height: number) => {
  el!.getBoundingClientRect = () => ({ width: 300, height }) as DOMRect
  return el
}

describe('scribeFieldKind', () => {
  it('checks a textarea and a single line someone composes as plain fields', () => {
    expect(scribeFieldKind(at('<textarea id="f"></textarea>'))).toBe('plain')
    expect(scribeFieldKind(at('<input id="f" type="text" aria-label="Subject">'))).toBe('plain')
    expect(scribeFieldKind(at('<label for="f">Add a comment</label><input id="f">'))).toBe('plain')
  })

  it('stays out of an unnamed single line: a rename box, a field in a form', () => {
    expect(scribeFieldKind(at('<input id="f" type="text">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" value="Q3 report.pdf">'))).toBeNull()
  })

  it('checks contenteditable and role=textbox editors as rich fields', () => {
    expect(scribeFieldKind(at('<div id="f" contenteditable="true">Hi</div>'))).toBe('rich')
    expect(scribeFieldKind(at('<div id="f" role="textbox" contenteditable="">Hi</div>'))).toBe(
      'rich'
    )
    expect(scribeFieldKind(at('<div contenteditable><p id="f">Hi</p></div>'))).toBe('rich')
  })

  it('reads the editable root, so a paragraph inside a titled box is judged by the box', () => {
    expect(
      scribeFieldKind(at('<div contenteditable aria-label="Page title"><p id="f">Hi</p></div>'))
    ).toBeNull()
  })

  it('stays out of a box in a heading: a page or card title, however it is named', () => {
    expect(
      scribeFieldKind(
        at('<h1><div id="f" contenteditable="true" placeholder="New page">Launch</div></h1>')
      )
    ).toBeNull()
    expect(scribeFieldKind(at('<h2><textarea id="f">Fix the export</textarea></h2>'))).toBeNull()
    expect(
      scribeFieldKind(at('<div role="heading"><div id="f" contenteditable="true">x</div></div>'))
    ).toBeNull()
  })

  it('stays out of a rich box too small to write in, unless it says it is a text box', () => {
    expect(scribeFieldKind(sized(at('<span id="f" contenteditable>Draft</span>'), 22))).toBeNull()
    expect(scribeFieldKind(sized(at('<div id="f" contenteditable>Hi</div>'), 120))).toBe('rich')
    expect(
      scribeFieldKind(sized(at('<div id="f" contenteditable role="textbox">Hi</div>'), 22))
    ).toBe('rich')
  })

  it('never checks a password, card or one-time-code field', () => {
    expect(scribeFieldKind(at('<input id="f" type="password">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" autocomplete="cc-number">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" autocomplete="one-time-code">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" name="card_number">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" aria-label="CVV">'))).toBeNull()
    expect(
      scribeFieldKind(at('<textarea id="f" autocomplete="new-password"></textarea>'))
    ).toBeNull()
  })

  it('stays out of form data named by autocomplete or by its label', () => {
    expect(
      scribeFieldKind(at('<textarea id="f" autocomplete="street-address"></textarea>'))
    ).toBeNull()
    expect(
      scribeFieldKind(
        at('<span id="l">Shipping address</span><textarea id="f" aria-labelledby="l"></textarea>')
      )
    ).toBeNull()
  })

  it('leaves words that only contain a secret word alone', () => {
    expect(scribeFieldKind(at('<textarea id="f" name="discarded_pinned_notes"></textarea>'))).toBe(
      'plain'
    )
  })

  it('never checks code editors, terminals or grids', () => {
    for (const host of [
      'class="monaco-editor"',
      'class="CodeMirror"',
      'class="cm-editor"',
      'class="ace_editor"',
      'class="xterm"',
      'role="grid"'
    ]) {
      expect(
        scribeFieldKind(at(`<div ${host}><div id="f" contenteditable="true">x</div></div>`))
      ).toBeNull()
      expect(scribeFieldKind(at(`<div ${host}><textarea id="f"></textarea></div>`))).toBeNull()
    }
  })

  it('skips boxes that hold queries, picks, addresses or nothing typed', () => {
    expect(scribeFieldKind(at('<input id="f" type="search">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" type="email" aria-label="Subject">'))).toBeNull()
    expect(scribeFieldKind(at('<input id="f" role="combobox" aria-label="Subject">'))).toBeNull()
    expect(scribeFieldKind(at('<search><textarea id="f"></textarea></search>'))).toBeNull()
    expect(
      scribeFieldKind(at('<form role="search"><textarea id="f"></textarea></form>'))
    ).toBeNull()
    expect(
      scribeFieldKind(at('<div id="f" contenteditable aria-autocomplete="list">x</div>'))
    ).toBeNull()
    expect(scribeFieldKind(at('<textarea id="f" readonly></textarea>'))).toBeNull()
    expect(scribeFieldKind(at('<textarea id="f" disabled></textarea>'))).toBeNull()
    expect(
      scribeFieldKind(at('<div id="f" contenteditable aria-readonly="true">x</div>'))
    ).toBeNull()
    expect(scribeFieldKind(at('<div id="f">not editable</div>'))).toBeNull()
    expect(scribeFieldKind(null)).toBeNull()
  })

  it('checks a composer with @-mention autocomplete: it is multi-line, not a picker', () => {
    const composer =
      '<div id="f" contenteditable role="textbox" aria-multiline="true" aria-autocomplete="list">x</div>'
    expect(scribeFieldKind(at(composer))).toBe('rich')
  })

  it('honours the opt-outs writing tools share, on the field or a page around it', () => {
    expect(scribeFieldKind(at('<textarea id="f" data-scribe="off"></textarea>'))).toBeNull()
    expect(
      scribeFieldKind(at('<div data-gramm="false"><textarea id="f"></textarea></div>'))
    ).toBeNull()
    expect(
      scribeFieldKind(
        at('<div data-scribe="off"><textarea id="f" data-scribe="on"></textarea></div>')
      )
    ).toBe('plain')
  })

  it('keeps quiet where the page turns writing suggestions off, but helps when asked', () => {
    const quiet = '<div writingsuggestions="false"><textarea id="f"></textarea></div>'
    expect(scribeFieldKind(at(quiet))).toBeNull()
    expect(scribeFieldKind(at(quiet), { invoked: true })).toBe('plain')
  })

  it('still checks a composer that only hides the browser spellcheck', () => {
    expect(scribeFieldKind(at('<textarea id="f" spellcheck="false"></textarea>'))).toBe('plain')
  })

  it('helps anywhere the person asks, except a secret or an opted-out field', () => {
    const invoked = { invoked: true }
    expect(scribeFieldKind(at('<input id="f" aria-label="Rename">'), invoked)).toBe('plain')
    expect(scribeFieldKind(at('<input id="f" type="search">'), invoked)).toBe('plain')
    expect(
      scribeFieldKind(at('<div role="grid"><div id="f" contenteditable>x</div></div>'), invoked)
    ).toBe('rich')
    expect(scribeFieldKind(at('<input id="f" type="password">'), invoked)).toBeNull()
    expect(scribeFieldKind(at('<input id="f" autocomplete="cc-number">'), invoked)).toBeNull()
    expect(scribeFieldKind(at('<input id="f" aria-label="Card number">'), invoked)).toBeNull()
    expect(
      scribeFieldKind(at('<textarea id="f" data-scribe="off"></textarea>'), invoked)
    ).toBeNull()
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
