// The box the person is in, read for the panel's Writing screen when it opens from the nav: its
// text, and its Markdown for a rich box. Only a box Scribe checks; never a password or card field.
// Pure DOM reads, tested on jsdom.

import { scribeField } from './fields'
import { toMarkdown } from './markdown'
import { readRichText } from './rich-text'

export interface FocusedField {
  readonly text: string
  readonly markdown?: string
  /** The page's host, for the per-site switch. */
  readonly site: string
}

export function focusedField(doc: Document): FocusedField | null {
  const found = scribeField(doc.activeElement)
  if (!found) {
    return null
  }
  const site = doc.location?.hostname ?? ''
  if (found.kind === 'plain') {
    return { text: (found.el as HTMLTextAreaElement | HTMLInputElement).value, site }
  }
  return { text: readRichText(found.el).text, markdown: toMarkdown(found.el), site }
}
