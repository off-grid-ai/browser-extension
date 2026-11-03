// Which boxes Scribe checks, and how it reads each. A DOM adapter, tested on jsdom: it reads the
// element into the shared FieldFacts and asks the shared rule, `isProseField` (@offgrid/writing),
// the one rule the desktop and the phone use too. Scribe helps where people write sentences and
// stays out of form data, secrets, search, names of things, grids and code
// (docs/SCRIBE_PROSE_FIELDS.md).
//
// Two kinds, one adapter each in the content script: `plain` (textarea, text input) keeps its
// value in a property and needs a mirror to find where a word is drawn; `rich` (contenteditable,
// role=textbox) is real DOM text, measured with Range.getClientRects.

import {
  isProseField,
  OPT_OUT_ATTRIBUTES,
  QUIET_ATTRIBUTES,
  type FieldFacts
} from '@offgrid/writing'

export type FieldKind = 'plain' | 'rich'

/** The person asked (the right-click menu, the shortcut, the panel): any field but a secret. */
export interface FieldAsk {
  readonly invoked?: boolean
}

/** Hosts where a "fix" would break someone's work: code editors, terminals and grids. */
const CODE_OR_GRID = [
  '.monaco-editor',
  '.cm-editor',
  '.CodeMirror',
  '.ace_editor',
  '.xterm',
  '[role=grid]',
  '[role=treegrid]',
  '[role=gridcell]'
].join(', ')

const SEARCH = '[role=search], search'

const HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]'

type TextBox = HTMLTextAreaElement | HTMLInputElement

const isTextBox = (el: Element): el is TextBox =>
  el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement

/** Everything that names the field: its attributes, the labels that point at it, its <label>,
 *  and the heading it sits in. */
function labelsOf(el: HTMLElement): string[] {
  const attrs = ['name', 'id', 'aria-label', 'placeholder', 'aria-placeholder']
  const named = attrs.map((a) => el.getAttribute(a) ?? '')
  const by = (el.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((id) => (id ? (el.ownerDocument.getElementById(id)?.textContent ?? '') : ''))
  const own = isTextBox(el) ? Array.from(el.labels ?? [], (l) => l.textContent ?? '') : []
  // A box in a heading is a title (Notion's page title, a card title), whatever it is called.
  const heading = el.closest(HEADING) ? ['title'] : []
  return [...named, ...by, ...own, ...heading].map((t) => t.trim()).filter(Boolean)
}

/** True when the nearest element carrying any of `attrs` sets it off, so spellcheck="true"-style
 *  values on the field win over the page around it. */
function setOff(el: HTMLElement, attrs: readonly (readonly [string, string])[]): boolean {
  return attrs.some(
    ([attr, off]) => el.closest(`[${attr}]`)?.getAttribute(attr)?.toLowerCase() === off
  )
}

/** A box that holds lines: a textarea, or a text box marked aria-multiline. A composer with
 *  @-mentions sets aria-autocomplete and is still a place to write, not a picker. */
function multiline(el: HTMLElement): boolean {
  return el instanceof HTMLTextAreaElement || el.getAttribute('aria-multiline') === 'true'
}

/** Its size on screen, where it is drawn. Not for a rich box that declares role=textbox: the
 *  page says it is a text box, and a chat composer is one line tall until someone types. */
function sizeOf(el: HTMLElement, kind: FieldFacts['kind']): FieldFacts['size'] {
  if (kind === 'rich' && el.getAttribute('role') === 'textbox') {
    return undefined
  }
  const { width, height } = el.getBoundingClientRect()
  return width || height ? { width, height } : undefined
}

function kindOf(el: HTMLElement): FieldFacts['kind'] {
  if (el instanceof HTMLTextAreaElement) {
    return 'textarea'
  }
  return el instanceof HTMLInputElement ? 'input' : 'rich'
}

function readOnly(el: HTMLElement): boolean {
  const locked = isTextBox(el) && (el.readOnly || el.disabled)
  return locked || el.getAttribute('aria-readonly') === 'true'
}

/** What the shared rule needs to know about the field. */
export function factsOf(el: HTMLElement): FieldFacts {
  const kind = kindOf(el)
  const role = el.getAttribute('role')
  const autocomplete = el.getAttribute('autocomplete')
  const size = sizeOf(el, kind)
  return {
    kind,
    ...(kind === 'input' ? { inputType: el.getAttribute('type') ?? '' } : {}),
    ...(autocomplete ? { autocomplete } : {}),
    ...(role ? { role } : {}),
    ...(size ? { size } : {}),
    labels: labelsOf(el),
    inCodeOrGrid: el.closest(CODE_OR_GRID) !== null,
    inSearch: el.closest(SEARCH) !== null,
    inPicker: el.hasAttribute('aria-autocomplete') && !multiline(el),
    optedOut: setOff(el, OPT_OUT_ATTRIBUTES),
    suggestionsOff: setOff(el, QUIET_ATTRIBUTES),
    readOnly: readOnly(el)
  }
}

/** The editable root that owns `el`: the topmost contenteditable ancestor, or el itself. */
export function editableRoot(el: Element): HTMLElement | null {
  let root: HTMLElement | null = null
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node instanceof HTMLElement && node.isContentEditable) {
      root = node
    }
  }
  return root
}

/** The element Scribe reads: the editable root for rich text, the box itself otherwise. */
function fieldOf(el: HTMLElement): { el: HTMLElement; kind: FieldKind } | null {
  if (isTextBox(el)) {
    return { el, kind: 'plain' }
  }
  const root = editableRoot(el)
  return root ? { el: root, kind: 'rich' } : null
}

/** The box to attach to for a focused element, or null where Scribe must stay out. */
export function scribeField(
  el: Element | null,
  ask: FieldAsk = {}
): { el: HTMLElement; kind: FieldKind } | null {
  const found = el instanceof HTMLElement ? fieldOf(el) : null
  return found && isProseField(factsOf(found.el), ask) ? found : null
}

/** What kind of box this is for Scribe, or null when it must not be checked. */
export function scribeFieldKind(el: Element | null, ask: FieldAsk = {}): FieldKind | null {
  return scribeField(el, ask)?.kind ?? null
}

/** Google Docs draws its text on a canvas: nothing to read, so only rewrite-from-selection. */
export function isCanvasEditor(url: string): boolean {
  try {
    const u = new URL(url)
    return u.hostname === 'docs.google.com' && /^\/(document|presentation)\//.test(u.pathname)
  } catch {
    return false
  }
}
