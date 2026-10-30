// Which boxes Scribe checks, and how it reads each. Pure DOM reads, tested on jsdom.
//
// Two kinds, one adapter each in the content script: `plain` (textarea, text input) keeps its
// value in a property and needs a mirror to find where a word is drawn; `rich` (contenteditable,
// role=textbox) is real DOM text, measured with Range.getClientRects.
//
// Never checked: passwords, card and one-time-code fields, anything read-only or disabled, and
// code editors (Monaco, CodeMirror, Ace), where a "fix" would break someone's code.

export type FieldKind = 'plain' | 'rich'

/** Input types that hold prose. `search` and `email` hold queries and addresses, not prose. */
const PROSE_INPUTS = new Set(['text', ''])

/** autocomplete tokens that mark a secret or a card field. */
const SECRET_AUTOCOMPLETE = /\b(?:cc-|one-time-code|current-password|new-password)/i

/** Names and labels that mark card numbers, codes and the like even without autocomplete. */
const SECRET_NAME =
  /(?:^|[^a-z])(?:card|cvc|cvv|ccnum|otp|one.?time|2fa|totp|passcode|pin|iban|ssn)(?:[^a-z]|$)/i

const CODE_EDITOR = '.monaco-editor, .cm-editor, .CodeMirror, .ace_editor'

function secretLike(el: Element): boolean {
  const attr = (name: string) => el.getAttribute(name) ?? ''
  if (SECRET_AUTOCOMPLETE.test(attr('autocomplete'))) {
    return true
  }
  const named = `${attr('name')} ${attr('id')} ${attr('aria-label')} ${attr('placeholder')}`
  return SECRET_NAME.test(named) || attr('inputmode') === 'numeric'
}

/** Search and pick-from-list boxes hold queries, not prose. */
function queryBox(el: Element): boolean {
  return (
    /^(?:combobox|searchbox)$/.test(el.getAttribute('role') ?? '') || !!el.closest('[role=search]')
  )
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

function richKind(el: HTMLElement): FieldKind | null {
  const root = editableRoot(el)
  return root && !root.closest(CODE_EDITOR) ? 'rich' : null
}

/** What kind of box this is for Scribe, or null when it must not be checked. */
export function scribeFieldKind(el: Element | null): FieldKind | null {
  if (!(el instanceof HTMLElement) || secretLike(el) || queryBox(el) || el.closest(CODE_EDITOR)) {
    return null
  }
  if (el instanceof HTMLTextAreaElement) {
    return el.readOnly || el.disabled ? null : 'plain'
  }
  if (el instanceof HTMLInputElement) {
    return PROSE_INPUTS.has(el.getAttribute('type')?.toLowerCase() ?? '') &&
      !el.readOnly &&
      !el.disabled
      ? 'plain'
      : null
  }
  return richKind(el)
}

/** The box to attach to for a focused element: the editable root for rich text. */
export function scribeField(el: Element | null): { el: HTMLElement; kind: FieldKind } | null {
  const kind = scribeFieldKind(el)
  if (!kind || !(el instanceof HTMLElement)) {
    return null
  }
  return { el: kind === 'rich' ? (editableRoot(el) ?? el) : el, kind }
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
