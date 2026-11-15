// A contenteditable box as plain text, and back: the engine checks a string, the underline and
// the fix need the DOM range for an offset in it. Pure DOM reads, tested on jsdom.
//
// The text is what the person sees, not the HTML source:
//   - Blocks (by tag, or by a computed display that is not inline) and <br> become "\n", so a
//     check never joins two lines, two table cells or two list items into one sentence.
//   - Where white space collapses (white-space: normal or nowrap), each run of source spaces and
//     new lines reads as one space, and none at the start of a line, as the page draws it.
//   - Hidden elements, a signature and a quoted reply are not read: they are not what the person
//     is writing now. Each becomes a line break, so text on either side stays apart.
//   - A non-editable island (a mention chip, an embed) becomes one object-replacement character:
//     it splits words but is never part of a fix.

const BLOCK =
  /^(?:P|DIV|LI|UL|OL|DL|DT|DD|H[1-6]|BLOCKQUOTE|PRE|TR|TD|TH|TABLE|THEAD|TBODY|SECTION|ARTICLE|HEADER|FOOTER|ASIDE|NAV|FIGURE|FIGCAPTION|ADDRESS|HR|CENTER)$/

/** Signatures and quoted replies in Gmail, Outlook web and Thunderbird-style mail. */
const NOT_WRITING =
  '.gmail_signature, [data-smartmail="gmail_signature"], .gmail_quote, #Signature, #divRplyFwdMsg, .moz-signature, .moz-cite-prefix, blockquote[type="cite"]'

export const ISLAND = '￼'

interface Segment {
  /** null for the separators and islands we add; they map to no text node. */
  readonly node: Text | null
  /** Where the segment starts in the flat text, and its length there. */
  readonly start: number
  readonly length: number
  /** Where it starts in the node, and how many of the node's characters it covers. */
  readonly nodeOffset: number
  readonly nodeLength: number
}

export interface RichText {
  readonly text: string
  readonly segments: readonly Segment[]
}

const style = (el: Element): CSSStyleDeclaration | null =>
  typeof getComputedStyle === 'function' ? getComputedStyle(el) : null

function isBlock(el: HTMLElement): boolean {
  if (BLOCK.test(el.tagName)) {
    return true
  }
  const display = style(el)?.display ?? ''
  return display !== '' && !display.startsWith('inline') && display !== 'contents'
}

function skipped(el: HTMLElement): boolean {
  return el.hidden || style(el)?.display === 'none' || el.matches(NOT_WRITING)
}

/** White space shows as written only under a pre-style white-space. */
const keepsSpaces = (el: Element | null): boolean =>
  el !== null && /^(?:pre|pre-wrap|pre-line|break-spaces)$/.test(style(el)?.whiteSpace ?? '')

const SPACES = /[ \t\n\r\f]+/g

class Reader {
  text = ''
  readonly segments: Segment[] = []

  add(piece: string, at: { node: Text; offset: number; length: number } | null): void {
    if (piece) {
      this.trailingSpace = false
      this.segments.push({
        node: at?.node ?? null,
        start: this.text.length,
        length: piece.length,
        nodeOffset: at?.offset ?? 0,
        nodeLength: at?.length ?? 0
      })
      this.text += piece
    }
  }

  /** The space a collapsed run left at the end of the text, if any. */
  private trailingSpace = false

  /** A line drops the space at its end, as the page draws it. */
  endLine(): void {
    if (this.trailingSpace) {
      this.segments.pop()
      this.text = this.text.slice(0, -1)
      this.trailingSpace = false
    }
  }

  newline(): void {
    this.endLine()
    if (this.text && !this.text.endsWith('\n')) {
      this.add('\n', null)
    }
  }

  /** A text node, its space runs collapsed unless its element keeps them. */
  textNode(node: Text): void {
    const data = node.data
    if (keepsSpaces(node.parentElement)) {
      this.add(data, { node, offset: 0, length: data.length })
      return
    }
    let at = 0
    for (const run of data.matchAll(SPACES)) {
      this.add(data.slice(at, run.index), { node, offset: at, length: run.index - at })
      // One space for the run, and none at the start of a line or after a space.
      if (this.text && !/[ \n]$/.test(this.text)) {
        this.add(' ', { node, offset: run.index, length: run[0].length })
        this.trailingSpace = true
      }
      at = run.index + run[0].length
    }
    this.add(data.slice(at), { node, offset: at, length: data.length - at })
  }

  element(child: HTMLElement): void {
    if (child.tagName === 'BR') {
      this.endLine()
      this.add('\n', null)
    } else if (skipped(child)) {
      this.newline()
    } else if (child.getAttribute('contenteditable') === 'false') {
      this.add(ISLAND, null)
    } else if (isBlock(child)) {
      this.newline()
      this.walk(child)
      this.newline()
    } else {
      this.walk(child)
    }
  }

  walk(el: Node): void {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        this.textNode(child as Text)
      } else if (child instanceof HTMLElement) {
        this.element(child)
      }
    }
  }
}

export function readRichText(root: HTMLElement): RichText {
  const reader = new Reader()
  reader.walk(root)
  return { text: reader.text, segments: reader.segments }
}

/** The text node and offset in it for a flat-text position, or null on a separator. */
function locate(rich: RichText, at: number, edge: 'start' | 'end') {
  for (const seg of rich.segments) {
    if (!seg.node) {
      continue
    }
    const end = seg.start + seg.length
    const inside = edge === 'start' ? at >= seg.start && at < end : at > seg.start && at <= end
    if (!inside) {
      continue
    }
    // A collapsed space stands for its whole run: start before it, end after it.
    const collapsed = seg.length !== seg.nodeLength
    if (collapsed) {
      return { node: seg.node, offset: seg.nodeOffset + (edge === 'end' ? seg.nodeLength : 0) }
    }
    return { node: seg.node, offset: seg.nodeOffset + (at - seg.start) }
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
    if (seg.node !== node || offset > seg.nodeOffset + seg.nodeLength) {
      continue
    }
    const into = Math.max(0, offset - seg.nodeOffset)
    return seg.start + (seg.length === seg.nodeLength ? into : Math.min(into, seg.length))
  }
  return -1
}
