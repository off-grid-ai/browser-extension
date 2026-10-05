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
  if (e.disabled) {
    bits.push('[disabled]')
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

function pressKey(doc: Document, key: string): PageToolResult {
  const el = (doc.activeElement as HTMLElement | null) ?? doc.body
  for (const type of ['keydown', 'keypress', 'keyup']) {
    el.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }))
  }
  if (key === 'Enter') {
    el.closest?.('form')?.requestSubmit()
  }
  return ok(`Pressed ${key}.`)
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
    return ok(formatAriaSnapshot(snapshotPage(doc, visible)))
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
