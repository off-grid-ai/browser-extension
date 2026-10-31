// Scribe's two field adapters: read the text, find where a span is drawn, and write a fix so the
// page's own undo and its framework state keep working. A shell (excluded from coverage): which
// fields, the offset map and the geometry are shared/writing, all tested.
//
// Writing a fix: select the span, then document.execCommand('insertText'). That is the one path
// every editor treats as typing: it fires real beforeinput and input events, lands on the undo
// stack, and React, Draft.js, Quill, ProseMirror and Lexical all pick it up. When a page blocks
// it, a cancelable beforeinput lets the editor apply the change itself; a plain field gets its
// value through the native setter plus an input event, which React reads.

import type { FieldKind } from '@shared/writing/fields'
import { offsetOf, rangeFor, readRichText, type RichText } from '@shared/writing/rich-text'
import type { Rect } from '@shared/writing/geometry'
import { mirrorPieces } from '@shared/writing/mirror'

export interface FieldAdapter {
  readonly el: HTMLElement
  readonly kind: FieldKind
  text(): string
  /** Client rects of [start, end) as drawn now, one per line box. */
  rects(spans: ReadonlyArray<readonly [number, number]>): Rect[][]
  /** The caret's offset in text(), or -1. */
  caret(): number
  /** The selected span of text(), or null when nothing is selected in the box. */
  selection(): readonly [number, number] | null
  /** Replace [start, end) with `text`. True when the field now holds the expected text. */
  replace(start: number, end: number, text: string): boolean
}

const toRect = (r: DOMRect): Rect => ({
  left: r.left,
  top: r.top,
  width: r.width,
  height: r.height
})

/** Styles a mirror copies so its text wraps exactly as the field's does. */
const MIRRORED = [
  'boxSizing',
  'width',
  'height',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderStyle',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'fontStretch',
  'letterSpacing',
  'wordSpacing',
  'lineHeight',
  'textTransform',
  'textIndent',
  'tabSize',
  'textAlign',
  'direction',
  'overflowWrap',
  'wordBreak'
] as const

type TextBox = HTMLTextAreaElement | HTMLInputElement

/** Typed text into a field, as a person would: on the undo stack and seen by the framework. */
function typeInto(text: string): boolean {
  try {
    return document.execCommand('insertText', false, text)
  } catch {
    return false
  }
}

function setNative(el: TextBox, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(
    new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: value })
  )
}

/** A cancelable beforeinput, for editors that apply changes themselves (Lexical, Slate). */
function askEditor(el: HTMLElement, text: string): void {
  el.dispatchEvent(
    new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertReplacementText',
      data: text
    })
  )
}

function plainAdapter(el: TextBox, mirrorHost: () => HTMLElement): FieldAdapter {
  const mirror = document.createElement('div')
  return {
    el,
    kind: 'plain',
    text: () => el.value,
    caret: () => el.selectionStart ?? -1,
    selection() {
      const [s, e] = [el.selectionStart ?? 0, el.selectionEnd ?? 0]
      return e > s ? [s, e] : null
    },
    rects(spans) {
      const style = getComputedStyle(el)
      const box = el.getBoundingClientRect()
      for (const prop of MIRRORED) {
        mirror.style[prop] = style[prop]
      }
      const single = el instanceof HTMLInputElement
      Object.assign(mirror.style, {
        position: 'fixed',
        left: `${box.left}px`,
        top: `${box.top}px`,
        visibility: 'hidden',
        overflow: 'hidden',
        whiteSpace: single ? 'pre' : 'pre-wrap',
        pointerEvents: 'none'
      })
      const marks: HTMLSpanElement[] = []
      mirror.replaceChildren(
        ...mirrorPieces(el.value, spans).map((piece) => {
          if (!piece.mark) {
            return piece.text
          }
          const mark = document.createElement('span')
          mark.textContent = piece.text
          marks.push(mark)
          return mark
        })
      )
      mirrorHost().append(mirror)
      mirror.scrollTop = el.scrollTop
      mirror.scrollLeft = el.scrollLeft
      const out = marks.map((m) => Array.from(m.getClientRects(), toRect))
      mirror.remove()
      return out
    },
    replace(start, end, text) {
      const before = el.value
      const want = before.slice(0, start) + text + before.slice(end)
      el.focus()
      el.setSelectionRange(start, end)
      if (!typeInto(text) || el.value !== want) {
        if (el.value === before) {
          setNative(el, want)
          el.setSelectionRange(start + text.length, start + text.length)
        }
      }
      return el.value === want
    }
  }
}

function richAdapter(el: HTMLElement): FieldAdapter {
  let snapshot: RichText | null = null
  const read = () => (snapshot = readRichText(el))
  return {
    el,
    kind: 'rich',
    text: () => read().text,
    selection() {
      const sel = el.ownerDocument.getSelection()
      if (
        !sel?.rangeCount ||
        sel.isCollapsed ||
        !el.contains(sel.anchorNode) ||
        !el.contains(sel.focusNode)
      ) {
        return null
      }
      const rich = read()
      const a = offsetOf(rich, sel.anchorNode as Node, sel.anchorOffset)
      const f = offsetOf(rich, sel.focusNode as Node, sel.focusOffset)
      return a < 0 || f < 0 || a === f ? null : [Math.min(a, f), Math.max(a, f)]
    },
    caret() {
      const sel = el.ownerDocument.getSelection()
      if (!sel?.rangeCount || !el.contains(sel.anchorNode)) {
        return -1
      }
      return offsetOf(snapshot ?? read(), sel.anchorNode as Node, sel.anchorOffset)
    },
    rects(spans) {
      const rich = read()
      return spans.map(([start, end]) => {
        const range = rangeFor(rich, start, end)
        return range ? Array.from(range.getClientRects(), toRect) : []
      })
    },
    replace(start, end, text) {
      const rich = read()
      const range = rangeFor(rich, start, end)
      const sel = el.ownerDocument.getSelection()
      if (!range || !sel) {
        return false
      }
      const want = rich.text.slice(0, start) + text + rich.text.slice(end)
      el.focus()
      sel.removeAllRanges()
      sel.addRange(range)
      if (!typeInto(text) && read().text === rich.text) {
        askEditor(el, text)
      }
      return read().text === want
    }
  }
}

export function adapterFor(
  el: HTMLElement,
  kind: FieldKind,
  mirrorHost: () => HTMLElement
): FieldAdapter {
  return kind === 'plain' ? plainAdapter(el as TextBox, mirrorHost) : richAdapter(el)
}
