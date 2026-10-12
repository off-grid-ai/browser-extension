// Playwright MCP's page contract, answered from the content script. Off Grid AI Desktop drives
// a web task with Playwright MCP tools (browser_snapshot, browser_click, ...). In its own
// browser Playwright runs them itself; in this one there is no debugger to give it (Chrome
// will not offer the permission as optional), so the desktop sends the same tool calls here
// (`page.call`) and this answers them in the same shape. The desktop's semantic loop runs
// unchanged.
//
// Built on the agent's own snapshot and hands (./snapshot.ts): element ids become Playwright
// refs (`e12`). Pure over a Document, so jsdom tests cover it. Password values are never
// read and the agent never types into a password field, as everywhere else.

import type { PageToolResult } from '../bridge/socket'
import { fitSnapshot } from './snapshot-budget'
import { setInputValue } from '../dom/input'
import { activate, SKIPPED_SCRIPT_NOTE } from '../dom/activate'
import {
  isRendered,
  performAction,
  snapshotNotices,
  snapshotPage,
  type PageSnapshot,
  type SnapshotElement,
  type VisibilityCheck
} from './snapshot'

/** The tools this answers in the page. Navigation and tabs are the worker's. */
export const IN_PAGE_TOOLS = [
  'browser_snapshot',
  'browser_click',
  'browser_type',
  'browser_select_option',
  'browser_press_key',
  'browser_hover',
  'browser_drag'
] as const
export type InPageTool = (typeof IN_PAGE_TOOLS)[number]

const ok = (text: string): PageToolResult => ({ text, isError: false })
const fail = (text: string): PageToolResult => ({ text, isError: true })

/** The ARIA role Playwright would print for one of our elements. */
export function roleOf(e: Pick<SnapshotElement, 'tag' | 'type'>): string {
  if (e.tag === 'a') {
    return 'link'
  }
  if (e.tag === 'select') {
    return 'combobox'
  }
  if (e.tag === 'textarea') {
    return 'textbox'
  }
  if (e.tag !== 'input') {
    return 'button'
  }
  const type = e.type ?? 'text'
  if (type === 'checkbox' || type === 'radio') {
    return type
  }
  return ['submit', 'button', 'reset', 'image'].includes(type) ? 'button' : 'textbox'
}

const quote = (s: string): string => JSON.stringify(s)

function elementLine(e: SnapshotElement): string {
  const bits = [`- ${roleOf(e)}${e.label ? ` ${quote(e.label)}` : ''}`]
  if (e.checked !== undefined) {
    bits.push(e.checked ? '[checked]' : '[unchecked]')
  }
  for (const state of ['disabled', 'required', 'invalid', 'filled'] as const) {
    if (e[state]) {
      bits.push(`[${state}]`)
    }
  }
  bits.push(`[ref=e${e.id}]`)
  const tail = e.value ? `: ${quote(e.value)}` : e.href ? `: ${e.href}` : ''
  return `${bits.join(' ')}${tail}`
}

/** The page in Playwright MCP's snapshot format: refs to act on, then the page text. */
export function formatAriaSnapshot(s: PageSnapshot): string {
  const text = s.text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `- text: ${quote(line)}`)
  return [
    '### Page state',
    `- Page URL: ${s.url}`,
    `- Page Title: ${s.title}`,
    '- Page Snapshot:',
    '```yaml',
    ...s.elements.map(elementLine),
    ...(s.headings ?? []).map(
      (h) => `- heading ${quote(h.text)} [level=${h.level}] [ref=e${h.id}]`
    ),
    ...text,
    '```',
    ...snapshotNotices(s)
  ].join('\n')
}

/** `e12` -> 12. Null for anything else. */
export function refId(raw: unknown): number | null {
  const m = typeof raw === 'string' ? /^e(\d{1,6})$/.exec(raw.trim()) : null
  return m ? Number(m[1]) : null
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Tab and Shift+Tab: move focus the way the browser would, in document order. */
function moveFocus(doc: Document, el: HTMLElement, back: boolean): string {
  const all = Array.from(doc.querySelectorAll<HTMLElement>(FOCUSABLE))
  if (!all.length) {
    return 'Nothing on the page can take focus.'
  }
  const at = all.indexOf(el)
  const next = all[(at + (back ? all.length - 1 : 1) + (at < 0 && back ? 1 : 0)) % all.length]!
  next.focus()
  const name = nameOf(next)
  return `Focus moved to ${next.tagName.toLowerCase()}${name ? ` "${name}"` : ''}.`
}

const nameOf = (el: Element): string =>
  el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''

/** Email and number fields have no caret API: their text can only be edited from the end. */
const hasCaret = (el: HTMLInputElement | HTMLTextAreaElement): boolean =>
  el.tagName === 'TEXTAREA' || /^(text|search|url|tel|password|)$/i.test(el.type)

/** Backspace and Delete in a text field: remove the selection or the character beside it. */
function editText(el: HTMLInputElement | HTMLTextAreaElement, key: string): string {
  if (!hasCaret(el)) {
    // The caret sits at the end after typing, so Backspace takes the last character and Delete
    // has nothing after it.
    if (key === 'Backspace' && el.value) {
      setInputValue(el, el.value.slice(0, -1))
    }
    return `Pressed ${key}.`
  }
  const start = el.selectionStart ?? el.value.length
  const end = el.selectionEnd ?? start
  const from = start !== end ? start : key === 'Backspace' ? Math.max(0, start - 1) : start
  const to = start !== end ? end : key === 'Delete' ? Math.min(el.value.length, end + 1) : end
  el.setRangeText('', from, to, 'end')
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return `Pressed ${key}.`
}

/** Enter in a textarea starts a new line at the caret. */
function newLine(el: HTMLTextAreaElement): string {
  el.setRangeText('\n', el.selectionStart, el.selectionEnd, 'end')
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return 'Pressed Enter and started a new line.'
}

const ACTIVATES_ON_ENTER =
  'button, a[href], input[type=submit], input[type=button], input[type=reset], input[type=image]'

/** What Enter does in a browser: a new line, a click on a button or link, or a form submit.
 *  Null when it has nothing to act on. */
function pressEnter(el: HTMLElement): string | null {
  if (el.tagName === 'TEXTAREA') {
    return newLine(el as HTMLTextAreaElement)
  }
  if (el.matches(ACTIVATES_ON_ENTER)) {
    const { skippedScript } = activate(el)
    return `Pressed Enter on "${nameOf(el)}".${skippedScript ? SKIPPED_SCRIPT_NOTE : ''}`
  }
  const form = isTextField(el) ? el.closest('form') : null
  if (form) {
    form.requestSubmit()
    return 'Pressed Enter and submitted the form.'
  }
  return null
}

/** Arrow keys on a select: step its choice. */
function stepSelect(el: HTMLSelectElement, key: string): string {
  const step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1
  const next = Math.min(el.options.length - 1, Math.max(0, el.selectedIndex + step))
  el.selectedIndex = next
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return `Chose "${el.options[next]?.text ?? ''}".`
}

const isTextField = (el: Element): el is HTMLInputElement | HTMLTextAreaElement =>
  el.tagName === 'TEXTAREA' ||
  (el.tagName === 'INPUT' &&
    /^(text|search|email|url|tel|password|number|)$/i.test((el as HTMLInputElement).type))

/**
 * Synthetic key events run page handlers but not the browser's own default action, so the keys
 * a task needs are performed here, and any other key says it was only sent to the page.
 */
function pressKey(doc: Document, key: string): PageToolResult {
  const el = (doc.activeElement as HTMLElement | null) ?? doc.body
  const events = ['keydown', 'keypress', 'keyup'].map(
    (type) => new KeyboardEvent(type, { key, bubbles: true, cancelable: true })
  )
  const allowed = events.map((e) => el.dispatchEvent(e))[0]
  if (!allowed) {
    return ok(`Pressed ${key}; the page handled it.`)
  }
  const entered = key === 'Enter' ? pressEnter(el) : null
  if (entered) {
    return ok(entered)
  }
  if (key === 'Tab' || key === 'Shift+Tab') {
    return ok(moveFocus(doc, el, key === 'Shift+Tab'))
  }
  if ((key === 'Backspace' || key === 'Delete') && isTextField(el)) {
    return (el as HTMLInputElement).type === 'password'
      ? fail('Refused: the agent does not edit password fields. Ask the user.')
      : ok(editText(el, key))
  }
  if (key.startsWith('Arrow') && el.tagName === 'SELECT') {
    return ok(stepSelect(el as HTMLSelectElement, key))
  }
  return ok(
    `Sent ${key} to the page. The browser's own action for it does not run here, so take a new snapshot to check what changed.`
  )
}

function hover(doc: Document, id: number): PageToolResult {
  const el = doc.querySelector(`[data-offgrid-id="${id}"]`)
  if (!el) {
    return fail(`No element e${id} on the page. Take a new snapshot.`)
  }
  for (const type of ['mouseover', 'mouseenter', 'mousemove']) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true }))
  }
  return ok(`Hovered e${id}.`)
}

function act(doc: Document, action: Parameters<typeof performAction>[1]): PageToolResult {
  const r = performAction(doc, action)
  return r.ok ? ok(r.message) : fail(r.message)
}

type Args = Record<string, unknown>
type RefTool = (doc: Document, id: number, args: Args) => PageToolResult

const firstString = (v: unknown): string =>
  Array.isArray(v) && typeof v[0] === 'string' ? v[0] : ''

/** The tools that act on one element, by ref. */
const BY_REF: Record<
  'browser_click' | 'browser_type' | 'browser_select_option' | 'browser_hover',
  RefTool
> = {
  browser_click: (doc, id) => act(doc, { tool: 'click', id }),
  browser_type: (doc, id, args) =>
    act(doc, {
      tool: 'type',
      id,
      text: typeof args.text === 'string' ? args.text : '',
      submit: args.submit === true
    }),
  browser_select_option: (doc, id, args) => {
    const value = firstString(args.values)
    return value ? act(doc, { tool: 'select', id, value }) : fail('values required')
  },
  browser_hover: hover
}

export interface PageToolCall {
  readonly tool: InPageTool
  readonly args: Args
}

/**
 * Run one in-page Playwright MCP tool. Refs come from the last browser_snapshot, as with
 * Playwright: a stale ref fails and asks for a new snapshot.
 */
export function runPageTool(
  doc: Document,
  { tool, args }: PageToolCall,
  visible: VisibilityCheck = isRendered
): PageToolResult {
  if (tool === 'browser_snapshot') {
    const snapshot = fitSnapshot(
      snapshotPage(doc, visible),
      (value) => new TextEncoder().encode(JSON.stringify(ok(formatAriaSnapshot(value)))).length
    )
    return ok(formatAriaSnapshot(snapshot))
  }
  if (tool === 'browser_press_key') {
    return typeof args.key === 'string' && args.key ? pressKey(doc, args.key) : fail('key required')
  }
  if (tool === 'browser_drag') {
    return fail('Dragging is not available in this browser. Try another way.')
  }
  const id = refId(args.target ?? args.ref)
  return id === null
    ? fail('A ref from the last snapshot is required (like e12).')
    : BY_REF[tool](doc, id, args)
}

/** Tools whose action can start a navigation (a link, a submit, Enter, a select's onchange). */
const MAY_NAVIGATE: ReadonlySet<string> = new Set([
  'browser_click',
  'browser_type',
  'browser_select_option',
  'browser_press_key'
])

/** After one of these, the next call must wait for the page it may have opened. */
export const mayNavigate = (tool: string): boolean => MAY_NAVIGATE.has(tool)

export const isInPageTool = (tool: string): tool is InPageTool =>
  (IN_PAGE_TOOLS as readonly string[]).includes(tool)
