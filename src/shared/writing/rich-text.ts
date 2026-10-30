// A contenteditable box as plain text, and back: the engine checks a string, the underline and
// the fix need the DOM range for an offset in it. Pure DOM reads, tested on jsdom.
//
// Blocks (p, div, li...) and <br> become "\n" so a check never joins two lines into one
// sentence. A non-editable island inside the box (a mention chip, an embed) becomes one
// object-replacement character: it splits words but is never part of a fix.

const BLOCK = /^(?:P|DIV|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|TR|TABLE|SECTION|ARTICLE|HEADER|FOOTER)$/

export const ISLAND = '￼'

interface Segment {
  /** null for the separators and islands we add; they map to no text node. */
  readonly node: Text | null
  /** Where the segment starts in the flat text. */
  readonly start: number
  readonly length: number
}

export interface RichText {
  readonly text: string
  readonly segments: readonly Segment[]
}

export function readRichText(root: HTMLElement): RichText {
  const segments: Segment[] = []
  let text = ''
  const add = (piece: string, node: Text | null) => {
    if (piece) {
      segments.push({ node, start: text.length, length: piece.length })
      text += piece
    }
  }
  const newline = () => {
    if (text && !text.endsWith('\n')) {
      add('\n', null)
    }
  }
  const walk = (el: Node) => {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        add((child as Text).data, child as Text)
        continue
      }
      if (!(child instanceof HTMLElement)) {
        continue
      }
      if (child.tagName === 'BR') {
        add('\n', null)
      } else if (child.getAttribute('contenteditable') === 'false') {
        add(ISLAND, null)
      } else if (BLOCK.test(child.tagName)) {
        newline()
        walk(child)
        newline()
      } else {
        walk(child)
      }
    }
  }
  walk(root)
  return { text, segments }
}

/** The text node and offset in it for a flat-text position, or null on a separator. */
function locate(rich: RichText, at: number, edge: 'start' | 'end') {
  for (const seg of rich.segments) {
    if (!seg.node) {
      continue
    }
    const inside =
      edge === 'start'
        ? at >= seg.start && at < seg.start + seg.length
        : at > seg.start && at <= seg.start + seg.length
    if (inside) {
      return { node: seg.node, offset: at - seg.start }
    }
  }
  return null
}

/** The DOM range for [start, end) of the flat text, or null when it does not map. */
export function rangeFor(rich: RichText, start: number, end: number): Range | null {
  const from = locate(rich, start, 'start')
  const to = locate(rich, end, 'end')
  if (!from || !to) {
    return null
  }
  const range = from.node.ownerDocument.createRange()
  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)
  return range
}

/** The flat-text offset of a DOM point inside the box (the caret), or -1. */
export function offsetOf(rich: RichText, node: Node, offset: number): number {
  for (const seg of rich.segments) {
    if (seg.node === node) {
      return seg.start + Math.min(offset, seg.length)
    }
  }
  return -1
}
