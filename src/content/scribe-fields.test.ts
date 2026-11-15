// @vitest-environment jsdom
// The field adapters against a real jsdom DOM. jsdom has no layout, no execCommand and no
// isContentEditable, so those three browser APIs are faked here, behaving as Chrome's do; the
// adapters' own logic (what they select, what they type, their fallbacks) runs for real.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { adapterFor } from './scribe-fields'

/** The browser's undo stack, as far as the test can see it: every insertText typed. */
let typed: string[] = []
let execWorks = true

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      return this.closest('[contenteditable="true"]') !== null
    }
  })
  // insertText as a browser does it: replace the selection as typing, on the undo stack.
  document.execCommand = ((command: string, _ui?: boolean, text = '') => {
    if (command !== 'insertText' || !execWorks) {
      return false
    }
    const active = document.activeElement
    if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
      active.setRangeText(text, active.selectionStart ?? 0, active.selectionEnd ?? 0, 'end')
    } else {
      const range = document.getSelection()!.getRangeAt(0)
      range.deleteContents()
      range.insertNode(document.createTextNode(text))
      active?.normalize()
    }
    typed.push(text)
    active?.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    return true
  }) as typeof document.execCommand
})

afterEach(() => {
  typed = []
  execWorks = true
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

const host = () => document.body.appendChild(document.createElement('div'))

const textarea = (value: string) => {
  const el = document.body.appendChild(document.createElement('textarea'))
  el.value = value
  return el
}

const editor = (html: string) => {
  const el = document.body.appendChild(document.createElement('div'))
  el.setAttribute('contenteditable', 'true')
  el.innerHTML = html
  return el
}

describe('plain field (textarea)', () => {
  it('selects the span and types the fix with insertText, so undo and the page see typing', () => {
    const el = textarea('I think teh plan works.')
    const seen: string[] = []
    el.addEventListener('input', () => seen.push(el.value))
    const field = adapterFor(el, 'plain', host)

    expect(field.replace(8, 11, 'the')).toBe(true)
    expect(el.value).toBe('I think the plan works.')
    expect(typed).toEqual(['the'])
    expect(seen).toEqual(['I think the plan works.'])
  })

  it('falls back to the native value setter and an input event when insertText is refused', () => {
    execWorks = false
    const el = textarea('the the plan')
    // A framework's own value tracker on the instance (React does this) is bypassed.
    const tracked = vi.fn()
    Object.defineProperty(el, 'value', {
      configurable: true,
      get: () =>
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.get!.call(el),
      set: tracked
    })
    const events: string[] = []
    el.addEventListener('input', (e) => events.push((e as InputEvent).inputType))

    expect(adapterFor(el, 'plain', host).replace(0, 7, 'the')).toBe(true)
    expect(el.value).toBe('the plan')
    expect(tracked).not.toHaveBeenCalled()
    expect(events).toEqual(['insertReplacementText'])
    expect(el.selectionStart).toBe(3)
  })

  it('reads its text and caret', () => {
    const el = textarea('hello')
    el.setSelectionRange(2, 2)
    const field = adapterFor(el, 'plain', host)
    expect(field.text()).toBe('hello')
    expect(field.caret()).toBe(2)
  })

  it('measures each span through a mirror that copies the field font, then removes it', () => {
    const el = textarea('the teh plan is is good')
    el.style.fontFamily = 'Georgia'
    const mirrorHost = host()
    let copiedFont = ''
    // Layout boundary: a mark's box is its text length in 8px columns.
    vi.spyOn(HTMLSpanElement.prototype, 'getClientRects').mockImplementation(function (
      this: HTMLSpanElement
    ) {
      copiedFont = (this.parentElement as HTMLElement).style.fontFamily
      const before = (this.parentElement!.textContent ?? '').indexOf(this.textContent ?? '')
      return [new DOMRect(before * 8, 0, (this.textContent ?? '').length * 8, 16)] as never
    })

    const rects = adapterFor(el, 'plain', () => mirrorHost).rects([
      [4, 7],
      [13, 18]
    ])
    expect(rects.map((r) => r.map((x) => [x.left, x.width]))).toEqual([[[32, 24]], [[104, 40]]])
    expect(copiedFont).toBe('Georgia')
    expect(mirrorHost.childElementCount).toBe(0)
  })
})

describe('rich field (contenteditable)', () => {
  it('selects the range across elements and types the fix with insertText', () => {
    const el = editor('<p>I think <b>teh</b> plan works.</p>')
    const field = adapterFor(el, 'rich', host)
    const start = field.text().indexOf('teh')

    expect(field.replace(start, start + 3, 'the')).toBe(true)
    expect(field.text()).toBe('I think the plan works.\n')
    expect(typed).toEqual(['the'])
  })

  it('asks the editor with a cancelable beforeinput when insertText is refused', () => {
    execWorks = false
    const el = editor('<p>the the plan</p>')
    // An editor that applies replacements itself (Lexical, Slate) on beforeinput.
    el.addEventListener('beforeinput', (e) => {
      const ev = e as InputEvent
      expect(ev.inputType).toBe('insertReplacementText')
      expect(ev.cancelable).toBe(true)
      document.getSelection()!.getRangeAt(0).deleteContents()
      document
        .getSelection()!
        .getRangeAt(0)
        .insertNode(document.createTextNode(ev.data ?? ''))
      el.normalize()
    })
    const field = adapterFor(el, 'rich', host)

    expect(field.replace(0, 7, 'the')).toBe(true)
    expect(field.text()).toBe('the plan\n')
  })

  it('reports a fix that did not land', () => {
    execWorks = false
    const field = adapterFor(editor('<p>teh</p>'), 'rich', host)
    expect(field.replace(0, 3, 'the')).toBe(false)
    expect(field.replace(50, 60, 'x')).toBe(false)
  })

  it('measures each span with Range.getClientRects and finds the caret', () => {
    const el = editor('<p>one <i>twoo</i></p>')
    // jsdom's Range has no layout at all: a span's box is its length in 8px columns.
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value(this: Range) {
        return [new DOMRect(this.startOffset * 8, 0, this.toString().length * 8, 16)]
      }
    })
    const field = adapterFor(el, 'rich', host)
    expect(field.rects([[4, 8]])[0]?.[0]?.width).toBe(32)

    const word = el.querySelector('i')!.firstChild!
    document.getSelection()!.collapse(word, 2)
    expect(field.caret()).toBe(6)
  })
})
