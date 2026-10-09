// The page as the agent sees it, and the agent's hands on it. Runs in the content script
// against the live DOM; pure over a Document so jsdom tests cover it.
//
// Interactive elements get a numeric id (a data attribute) the model refers back to. Values
// of password fields are never read, and typing into them is refused: the agent does not
// handle secrets, the vault does.

import { extractPage } from '../extract/page-text'
import type { AgentAction } from './tools'
import { setInputValue } from '../dom/input'

export const ID_ATTR = 'data-offgrid-id'

const INTERACTIVE = [
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'textarea',
  'select',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[contenteditable="true"]'
].join(',')

export const MAX_ELEMENTS = 120
const PAGE_TEXT_CHARS = 4000

export interface SnapshotElement {
  readonly id: number
  readonly tag: string
  readonly label: string
  readonly type?: string
  readonly value?: string
  readonly href?: string
  readonly checked?: boolean
  readonly disabled?: boolean
}

export interface PageSnapshot {
  readonly url: string
  readonly title: string
  readonly text: string
  readonly elements: readonly SnapshotElement[]
  /** Visible controls past MAX_ELEMENTS, left out of `elements`. */
  readonly moreElements?: number
  /** True when the page text was longer than the snapshot keeps. */
  readonly textCut?: boolean
  /** Headings, numbered after the controls: Playwright gives them refs a task can cite. */
  readonly headings?: readonly SnapshotHeading[]
}

export interface SnapshotHeading {
  readonly id: number
  readonly level: number
  readonly text: string
}

const MAX_HEADINGS = 30
const HEADINGS = 'h1,h2,h3,h4,h5,h6,[role="heading"]'

/** The visible headings, numbered from `firstId`, in document order. */
function numberHeadings(
  doc: Document,
  visible: VisibilityCheck,
  firstId: number
): SnapshotHeading[] {
  const out: SnapshotHeading[] = []
  for (const el of Array.from(doc.querySelectorAll(HEADINGS))) {
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
    if (out.length >= MAX_HEADINGS || !text || el.hasAttribute(ID_ATTR) || !visible(el)) {
      continue
    }
    const id = firstId + out.length
    el.setAttribute(ID_ATTR, String(id))
    const level = Number(/^h(\d)$/i.exec(el.tagName)?.[1] ?? el.getAttribute('aria-level') ?? 2)
    out.push({ id, level, text })
  }
  return out
}

export type VisibilityCheck = (el: Element) => boolean

/** Real layout check. Injected so jsdom (which has no layout) can substitute one. */
export const isRendered: VisibilityCheck = (el) => {
  const rect = el.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) {
    return false
  }
  const style = el.ownerDocument.defaultView?.getComputedStyle(el)
  return style?.visibility !== 'hidden' && style?.display !== 'none'
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

/** What an input shows as its own text: placeholder, or a button-type input's value. */
function inputText(el: Element): string {
  if (el.tagName !== 'INPUT') {
    return ''
  }
  const input = el as HTMLInputElement
  if (input.type === 'password') {
    return ''
  }
  return (
    input.placeholder || (input.type === 'submit' || input.type === 'button' ? input.value : '')
  )
}

function labelFor(el: Element): string | null | undefined {
  const id = el.getAttribute('id')
  // Compared directly rather than via a [for="..."] selector: an id can contain characters
  // that would need escaping, and a page controls its ids.
  return id
    ? Array.from(el.ownerDocument.getElementsByTagName('label')).find((l) => l.htmlFor === id)
        ?.textContent
    : null
}

/** The accessible-ish name a person would use for this control: first source that has one. */
export function elementLabel(el: Element): string {
  const labelledBy = el.getAttribute('aria-labelledby')
  const sources: Array<() => string | null | undefined> = [
    () => el.getAttribute('aria-label'),
    () => (labelledBy ? el.ownerDocument.getElementById(labelledBy)?.textContent : null),
    () => labelFor(el),
    () => inputText(el),
    () => el.getAttribute('title'),
    () => el.getAttribute('alt'),
    () => el.textContent,
    () => el.closest('label')?.textContent,
    () => el.getAttribute('name')
  ]
  for (const source of sources) {
    const text = clean(source())
    if (text) {
      return text
    }
  }
  return ''
}

function describe(el: Element, id: number): SnapshotElement {
  const tag = el.tagName.toLowerCase()
  const input = el as HTMLInputElement
  const type = tag === 'input' ? input.type : undefined
  const isSecret = type === 'password'
  const value =
    !isSecret && (tag === 'input' || tag === 'textarea' || tag === 'select') && type !== 'checkbox'
      ? clean((el as HTMLInputElement).value)
      : undefined
  const href = tag === 'a' ? (el as HTMLAnchorElement).href : undefined
  return {
    id,
    tag,
    label: elementLabel(el),
    ...(type ? { type } : {}),
    ...(value ? { value } : {}),
    ...(href ? { href } : {}),
    ...(type === 'checkbox' || type === 'radio' ? { checked: input.checked } : {}),
    ...((el as HTMLButtonElement).disabled ? { disabled: true } : {})
  }
}

/** Number the visible interactive elements and read the page. Re-numbers on every call. */
export function snapshotPage(doc: Document, visible: VisibilityCheck = isRendered): PageSnapshot {
  doc.querySelectorAll(`[${ID_ATTR}]`).forEach((el) => el.removeAttribute(ID_ATTR))
  const elements: SnapshotElement[] = []
  let moreElements = 0
  for (const el of Array.from(doc.querySelectorAll(INTERACTIVE))) {
    if (!visible(el)) {
      continue
    }
    if (elements.length >= MAX_ELEMENTS) {
      moreElements++
      continue
    }
    const id = elements.length + 1
    el.setAttribute(ID_ATTR, String(id))
    elements.push(describe(el, id))
  }
  const headings = numberHeadings(doc, visible, elements.length + 1)
  const page = extractPage(doc)
  const textCut = page.text.length > PAGE_TEXT_CHARS
  return {
    url: doc.location?.href ?? '',
    title: doc.title,
    text: page.text.slice(0, PAGE_TEXT_CHARS),
    elements,
    ...(moreElements ? { moreElements } : {}),
    ...(textCut ? { textCut } : {}),
    ...(headings.length ? { headings } : {})
  }
}

/** What a snapshot left out, said to the model so it scrolls instead of assuming. */
export function snapshotNotices(s: PageSnapshot): string[] {
  return [
    s.moreElements ? `(${s.moreElements} more controls not listed; scroll to reach them.)` : '',
    s.textCut ? '(Page text was cut; scroll for the rest.)' : ''
  ].filter(Boolean)
}

/** Snapshot as compact text for the model: one element per line. */
export function formatSnapshot(s: PageSnapshot): string {
  const lines = s.elements.map((e) => {
    const bits = [
      `[${e.id}] ${e.tag}${e.type ? `:${e.type}` : ''}`,
      e.label && `"${e.label}"`,
      e.value && `value="${e.value}"`,
      e.checked !== undefined && (e.checked ? 'checked' : 'unchecked'),
      e.disabled && 'disabled',
      e.href && `-> ${e.href}`
    ]
    return bits.filter(Boolean).join(' ')
  })
  const notices = snapshotNotices(s)
  return `URL: ${s.url}\nTitle: ${s.title}\n\nInteractive elements:\n${lines.join('\n') || '(none)'}\n\nPage text:\n${s.text}${notices.length ? `\n\n${notices.join('\n')}` : ''}`
}

export interface ActResult {
  readonly ok: boolean
  readonly message: string
  /** The target element's name, so the panel can say "Clicking "Sign in"". */
  readonly label?: string
}

/** The element the last snapshot numbered `id`, or null when the id is stale. */
export function findById(doc: Document, id: number): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`[${ID_ATTR}="${id}"]`)
}

function pressEnter(el: HTMLElement) {
  for (const type of ['keydown', 'keypress', 'keyup']) {
    el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true }))
  }
  const form = el.closest('form')
  if (form) {
    form.requestSubmit()
  }
}

type ElementAction = Extract<AgentAction, { id: number }>

/** Codes, cards and CAPTCHAs, as the desktop matches them (isPrivateSemanticTarget). */
const SENSITIVE =
  /password|passcode|one[- ]?time|verification code|\botp\b|captcha|card number|cvv|cvc|security code/i
const SENSITIVE_AUTOCOMPLETE = /one-time-code|cc-(number|csc|exp)|current-password|new-password/

/** Fields whose entry stays with the user, whatever the model asks. */
function isSensitiveField(el: HTMLInputElement): boolean {
  if (el.type === 'password' || SENSITIVE_AUTOCOMPLETE.test(el.autocomplete ?? '')) {
    return true
  }
  const described = [
    elementLabel(el),
    el.name,
    el.id.replace(/[-_]/g, ' '),
    el.placeholder ?? ''
  ].join(' ')
  return SENSITIVE.test(described)
}

/** A rich-text editor (mail and chat composers): contenteditable, not a form field. */
const isEditable = (el: HTMLElement): boolean =>
  ['', 'true', 'plaintext-only'].includes(el.getAttribute('contenteditable') ?? 'none')

/** Replaces the editor's text and fires input, which editors listen for to update state. */
function typeIntoEditor(el: HTMLElement, text: string, label: string): ActResult {
  el.focus()
  el.textContent = text
  const View = el.ownerDocument.defaultView
  const event = View?.InputEvent
    ? new View.InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })
    : new Event('input', { bubbles: true })
  el.dispatchEvent(event)
  return { ok: true, message: `Typed into "${label}".` }
}

function actOn(el: HTMLElement, action: ElementAction): ActResult {
  const label = elementLabel(el) || el.tagName.toLowerCase()
  if (action.tool === 'click') {
    el.scrollIntoView?.({ block: 'center' })
    el.click()
    return { ok: true, message: `Clicked "${label}".` }
  }
  if (action.tool === 'type' && isEditable(el)) {
    return typeIntoEditor(el, action.text, label)
  }
  if (action.tool === 'type') {
    if (
      !(el instanceof el.ownerDocument.defaultView!.HTMLInputElement) &&
      el.tagName !== 'TEXTAREA'
    ) {
      return { ok: false, message: `Element ${action.id} is not a text field.` }
    }
    if (isSensitiveField(el as HTMLInputElement)) {
      return {
        ok: false,
        message: 'Refused: the agent does not type passwords, codes or card details. Ask the user.'
      }
    }
    el.focus()
    setInputValue(el as HTMLInputElement, action.text)
    if (action.submit) {
      pressEnter(el)
    }
    return { ok: true, message: `Typed into "${label}"${action.submit ? ' and submitted' : ''}.` }
  }
  if (el.tagName !== 'SELECT') {
    return { ok: false, message: `Element ${action.id} is not a dropdown.` }
  }
  const select = el as HTMLSelectElement
  const wanted = action.value.toLowerCase()
  const option = Array.from(select.options).find(
    (o) => o.value.toLowerCase() === wanted || o.text.trim().toLowerCase() === wanted
  )
  if (!option) {
    return { ok: false, message: `No option "${action.value}" in "${label}".` }
  }
  select.value = option.value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  return { ok: true, message: `Chose "${option.text.trim()}" in "${label}".` }
}

/** Perform an in-page action. Navigation-level actions are the worker's, not this. */
export function performAction(doc: Document, action: AgentAction): ActResult {
  if (action.tool === 'scroll') {
    const view = doc.defaultView
    view?.scrollBy?.({ top: (action.direction === 'down' ? 1 : -1) * view.innerHeight * 0.8 })
    return { ok: true, message: `Scrolled ${action.direction}.` }
  }
  if (action.tool !== 'click' && action.tool !== 'type' && action.tool !== 'select') {
    return { ok: false, message: `${action.tool} is not a page action.` }
  }
  const el = findById(doc, action.id)
  if (!el) {
    return {
      ok: false,
      message: `Element ${action.id} not found, the id is stale. Call read_page for a fresh snapshot.`
    }
  }
  const label = elementLabel(el)
  return { ...actOn(el, action), ...(label ? { label } : {}) }
}
