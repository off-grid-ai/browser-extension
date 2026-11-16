// A rich box's span read as light Markdown and written back as formatted HTML, so a rewrite keeps
// its lists, bold, italics and links. The span grows to whole blocks first: a rewrite of part of a
// list item rewrites the item, and a rewrite of every item replaces the list. The write is one
// insertHTML, the browser's own undoable edit. Pure DOM, tested on jsdom.

import { listItemsHtml, markdownHtml, inlineHtml, toMarkdown } from './markdown'
import { rangeFor, readRichText, type RichText } from './rich-text'

/** A span of the box, grown to whole blocks, with its Markdown. */
export interface Formatted {
  readonly start: number
  readonly end: number
  readonly markdown: string
}

const BLOCK = /^(?:P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE)$/

/** The block (or list item) that holds `node`, inside the box; the box itself when none. */
function blockOf(node: Node, root: HTMLElement): HTMLElement {
  for (let at: Node | null = node; at && at !== root; at = at.parentNode) {
    if (at instanceof HTMLElement && BLOCK.test(at.tagName)) {
      return at
    }
  }
  return root
}

/** How the new text goes in: inside one block, as list items, or as whole blocks. */
type Mode = 'inline' | 'items' | 'blocks'

interface Grown {
  readonly range: Range
  readonly mode: Mode
  /** The list the span sits in, when it is items of one list. */
  readonly list: HTMLElement | null
  /** The nodes whose text the grown span covers; null when it is the span as given. */
  readonly nodes: readonly Node[] | null
}

function grow(root: HTMLElement, range: Range): Grown {
  const first = blockOf(range.startContainer, root)
  const last = blockOf(range.endContainer, root)
  const grown = root.ownerDocument.createRange()
  const sameList = first.tagName === 'LI' && first.parentElement === last.parentElement
  const list = sameList ? first.parentElement : null
  const items = list ? Array.from(list.children).filter((c) => c.tagName === 'LI') : []
  if (list && items.length > 1 && items[0] === first && items.at(-1) === last) {
    grown.selectNode(list)
    return { range: grown, mode: 'blocks', list, nodes: [list] }
  }
  if (first === root || last === root) {
    return { range, mode: 'inline', list: null, nodes: null }
  }
  if (first === last) {
    grown.selectNodeContents(first)
    return { range: grown, mode: 'inline', list, nodes: [first] }
  }
  grown.setStartBefore(first)
  grown.setEndAfter(last)
  return { range: grown, mode: list ? 'items' : 'blocks', list, nodes: [first, last] }
}

/** The flat-text span the given nodes cover. */
function spanOf(rich: RichText, nodes: readonly Node[]): readonly [number, number] | null {
  let start = Infinity
  let end = -1
  for (const seg of rich.segments) {
    if (seg.node && nodes.some((n) => n === seg.node || n.contains(seg.node))) {
      start = Math.min(start, seg.start)
      end = Math.max(end, seg.start + seg.length)
    }
  }
  return end < 0 ? null : [start, end]
}

function grownSpan(root: HTMLElement, start: number, end: number) {
  const rich = readRichText(root)
  const range = rangeFor(rich, start, end)
  if (!range) {
    return null
  }
  const g = grow(root, range)
  const span = g.nodes ? spanOf(rich, g.nodes) : ([start, end] as const)
  return span ? { ...g, span } : null
}

/** The span as Markdown, grown to whole blocks; null when it does not map to the box. */
export function readFormatted(root: HTMLElement, start: number, end: number): Formatted | null {
  const g = grownSpan(root, start, end)
  if (!g) {
    return null
  }
  const kind = g.list?.tagName === 'OL' ? 'OL' : g.list ? 'UL' : null
  const markdown = toMarkdown(g.range.cloneContents(), kind)
  return { start: g.span[0], end: g.span[1], markdown }
}

const MARKER = /^\s*(?:[-*•]|\d+[.)])\s+/

/** The HTML that replaces a grown span: a block's inline markup, list items, or blocks. */
function htmlFor(mode: Mode, markdown: string): string {
  if (mode === 'items') {
    return listItemsHtml(markdown)
  }
  if (mode === 'blocks') {
    return markdownHtml(markdown)
  }
  const lines = markdown.split('\n').filter((l) => l.trim())
  return lines.map((l) => inlineHtml(l.replace(MARKER, '').trim())).join('<br>')
}

/**
 * Replace the span (grown to whole blocks, as `readFormatted` read it) with formatted HTML from
 * the Markdown, as one undoable edit. False when the browser refused it.
 */
export function writeFormatted(
  root: HTMLElement,
  span: { readonly start: number; readonly end: number },
  markdown: string
): boolean {
  const g = grownSpan(root, span.start, span.end)
  const sel = root.ownerDocument.getSelection()
  if (!g || !sel) {
    return false
  }
  root.focus()
  sel.removeAllRanges()
  sel.addRange(g.range)
  try {
    const html = htmlFor(g.mode, markdown)
    const item = g.mode === 'items' ? (g.nodes?.[0] as HTMLElement | undefined) : undefined
    return document.execCommand('insertHTML', false, item ? styledLike(item, html) : html)
  } catch {
    return false
  }
}

/**
 * New list items dressed like the item they replace: a host that styles each item inline (Gmail's
 * margin-left) would otherwise show the rewritten items out of line with the rest of the list.
 */
function styledLike(item: HTMLElement, html: string): string {
  const template = item.ownerDocument.createElement('template')
  template.innerHTML = html
  for (const li of Array.from(template.content.children)) {
    for (const attr of Array.from(item.attributes)) {
      if (attr.name !== 'id' && !li.hasAttribute(attr.name)) {
        li.setAttribute(attr.name, attr.value)
      }
    }
  }
  return template.innerHTML
}

/** The whole box rewritten: its contents replaced with formatted HTML, as one undoable edit. */
export function writeFormattedAll(root: HTMLElement, markdown: string): boolean {
  const sel = root.ownerDocument.getSelection()
  if (!sel) {
    return false
  }
  const range = root.ownerDocument.createRange()
  range.selectNodeContents(root)
  root.focus()
  sel.removeAllRanges()
  sel.addRange(range)
  try {
    return document.execCommand('insertHTML', false, markdownHtml(markdown))
  } catch {
    return false
  }
}
