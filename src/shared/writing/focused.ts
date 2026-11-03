// The box the person is in, read for the panel's Writing screen (opened from the nav or from
// "Rewrite with Off Grid AI" in the right-click menu): its text, and its Markdown for a rich box.
// With a selection in the box, only the selection, grown to whole blocks in a rich box so a list
// keeps its bullets, with its span so the panel writes the result back over it. With a selection
// outside any box (a page being read), its text alone: the panel copies, as it cannot write
// there. The person asked, so any box but a secret or an opted-out one (a rename box too), not
// only the boxes Scribe checks unasked. Pure DOM reads, tested on jsdom.

import { htmlToMarkdown } from '@offgrid/writing'
import { scribeField } from './fields'
import { readFormatted } from './formatted'
import { toMarkdown } from './markdown'
import { offsetOf, readRichText } from './rich-text'
import { selectionWorth, type Selected } from './selection'

export interface FocusedField {
  readonly text: string
  readonly markdown?: string
  /** The page's host, for the per-site switch. */
  readonly site: string
  /** The part of the box's text this is: the selection. Absent for the whole box. */
  readonly span?: Selected
  /** False for a selection outside any box: nothing to write back into. */
  readonly editable?: false
}

type TextBox = HTMLTextAreaElement | HTMLInputElement

function plainSelection(el: TextBox, site: string): FocusedField {
  const span = selectionWorth(el.value, [el.selectionStart ?? 0, el.selectionEnd ?? 0])
  return span
    ? { text: el.value.slice(span.start, span.end), site, span }
    : { text: el.value, site }
}

/** The box's selection as offsets in its flat text, or null. */
function richSpan(el: HTMLElement, text: string): readonly [number, number] | null {
  const sel = el.ownerDocument.getSelection()
  if (!sel?.rangeCount || sel.isCollapsed || !sel.anchorNode || !sel.focusNode) {
    return null
  }
  if (!el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) {
    return null
  }
  const rich = readRichText(el)
  const a = offsetOf(rich, sel.anchorNode, sel.anchorOffset)
  const f = offsetOf(rich, sel.focusNode, sel.focusOffset)
  const span = a < 0 || f < 0 ? null : selectionWorth(text, [Math.min(a, f), Math.max(a, f)])
  return span ? [span.start, span.end] : null
}

function richSelection(el: HTMLElement, site: string): FocusedField {
  const text = readRichText(el).text
  const at = richSpan(el, text)
  const grown = at ? readFormatted(el, at[0], at[1]) : null
  if (grown) {
    return {
      text: text.slice(grown.start, grown.end),
      markdown: grown.markdown,
      site,
      span: { start: grown.start, end: grown.end }
    }
  }
  return { text, markdown: toMarkdown(el), site }
}

/** The selection's HTML, inside its list when it is list items, so a list stays a list. */
function selectionHtml(range: Range): string {
  const box = range.startContainer.ownerDocument!.createElement('div')
  box.append(range.cloneContents())
  const at = range.commonAncestorContainer
  const list = (at instanceof Element ? at : at.parentElement)?.closest('ul, ol')
  const items = box.firstElementChild?.tagName === 'LI'
  return list && items
    ? `<${list.tagName.toLowerCase()}>${box.innerHTML}</${list.tagName.toLowerCase()}>`
    : box.innerHTML
}

/** Selected text on the page itself, outside any box, with its formatting as Markdown. */
function pageSelection(doc: Document, site: string): FocusedField | null {
  const sel = doc.getSelection()
  const text = sel?.toString().trim() ?? ''
  if (!sel?.rangeCount || !selectionWorth(text, [0, text.length])) {
    return null
  }
  const markdown = htmlToMarkdown(selectionHtml(sel.getRangeAt(0))).trim()
  return { text, ...(markdown ? { markdown } : {}), site, editable: false }
}

export function focusedField(doc: Document): FocusedField | null {
  const site = doc.location?.hostname ?? ''
  const found = scribeField(doc.activeElement, { invoked: true })
  if (!found) {
    return pageSelection(doc, site)
  }
  return found.kind === 'plain'
    ? plainSelection(found.el as TextBox, site)
    : richSelection(found.el, site)
}

/** Where a result goes back to: the box's frame, or nowhere for page text outside a box. */
export function writableAt<T extends object>(
  field: FocusedField,
  at: T
): { readonly target?: T; readonly span?: Selected } {
  return field.editable === false ? {} : { target: at, ...(field.span ? { span: field.span } : {}) }
}
