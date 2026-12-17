// Form and field detection over a real Document.
//
// Finds the inputs a fill would target, resolves which password box is which, classifies
// the form, and captures what the user typed on submit (for the save prompt). It also
// produces the plain FieldSnapshot that safety.ts judges. Reads the DOM; never writes it.

import { classifyField, isPasswordRole, type FieldRole } from './field-roles'
import type { FieldSnapshot } from './safety'
import type { SubmittedCard } from '../vault/types'

export type FormKind = 'login' | 'signup' | 'change-password' | 'card' | 'address' | 'unknown'

export type FillableElement = HTMLInputElement | HTMLSelectElement

export interface DetectedField {
  readonly el: FillableElement
  readonly role: FieldRole
}

export interface DetectedForm {
  /** The owning <form>, or null for the group of fields that sit in no form. */
  readonly form: HTMLFormElement | null
  readonly kind: FormKind
  readonly fields: readonly DetectedField[]
}

interface Candidate {
  readonly el: FillableElement
  role: FieldRole | null
}

const CARD_ROLES: ReadonlySet<FieldRole> = new Set(['cc-number', 'cc-csc'])
const IDENTITY_ROLES: ReadonlySet<FieldRole> = new Set([
  'name',
  'given-name',
  'family-name',
  'organization',
  'tel',
  'email',
  'address-line1',
  'address-line2',
  'address-level2',
  'address-level1',
  'postal-code',
  'country'
])
const ADDRESS_ANCHORS: ReadonlySet<FieldRole> = new Set([
  'address-line1',
  'postal-code',
  'address-level2'
])
/** An identity form needs at least this many identity fields, so a lone email box is not one. */
const MIN_IDENTITY_FIELDS = 3

// ---- Password role resolution -------------------------------------------------------------

/** Slots that unlabelled password boxes fill, by how many password boxes the form has. */
function passwordSlots(count: number, hasExplicitCurrent: boolean): FieldRole[] {
  if (count === 1) {
    return ['current-password']
  }
  if (count === 2) {
    return hasExplicitCurrent ? ['new-password'] : ['new-password', 'confirm-password']
  }
  return ['current-password', 'new-password', 'confirm-password']
}

/**
 * Turn generic 'password' roles into current/new/confirm by position, and demote a second
 * `new-password` to confirm (sites commonly mark both boxes autocomplete=new-password).
 */
export function resolvePasswordRoles(cands: Candidate[]): void {
  const pw = cands.filter((c) => c.role !== null && isPasswordRole(c.role))
  const used = new Set(pw.map((c) => c.role))
  const slots = passwordSlots(pw.length, used.has('current-password')).filter((s) => !used.has(s))
  let seenNew = false
  for (const c of pw) {
    if (c.role === 'password') {
      c.role = slots.shift() ?? 'confirm-password'
    }
    if (c.role === 'new-password') {
      c.role = seenNew ? 'confirm-password' : 'new-password'
      seenNew = true
    }
  }
}

/**
 * Login forms often give the username box no recognisable name ("q1", "field-a"). When a
 * form has a password and no username/email field, the last unclassified text-like box
 * before the first password box is the username.
 */
export function inferUsername(cands: Candidate[]): void {
  if (cands.some((c) => c.role === 'username' || c.role === 'email')) {
    return
  }
  const firstPw = cands.findIndex((c) => c.role !== null && isPasswordRole(c.role))
  if (firstPw <= 0) {
    return
  }
  for (let i = firstPw - 1; i >= 0; i -= 1) {
    const c = cands[i]
    if (c !== undefined && c.role === null && c.el.tagName.toLowerCase() === 'input') {
      c.role = 'username'
      return
    }
  }
}

// ---- Form classification ------------------------------------------------------------------

export function classifyForm(roles: readonly FieldRole[]): FormKind {
  const has = (r: FieldRole): boolean => roles.includes(r)
  if (roles.some((r) => CARD_ROLES.has(r))) {
    return 'card'
  }
  if (has('current-password') && has('new-password')) {
    return 'change-password'
  }
  if (has('new-password') || has('confirm-password')) {
    return 'signup'
  }
  if (has('current-password') || has('password') || has('username')) {
    return 'login'
  }
  const identity = roles.filter((r) => IDENTITY_ROLES.has(r))
  if (identity.length >= MIN_IDENTITY_FIELDS || roles.some((r) => ADDRESS_ANCHORS.has(r))) {
    return 'address'
  }
  return 'unknown'
}

function analyse(form: HTMLFormElement | null, els: readonly FillableElement[]): DetectedForm {
  const cands: Candidate[] = els.map((el) => ({ el, role: classifyField(el) }))
  resolvePasswordRoles(cands)
  inferUsername(cands)
  const fields: DetectedField[] = []
  for (const c of cands) {
    if (c.role !== null) {
      fields.push({ el: c.el, role: c.role })
    }
  }
  const roles = fields.map((f) => f.role)
  if (isNewsletter(form, roles)) {
    return { form, kind: 'unknown', fields: [] }
  }
  return { form, kind: classifyForm(roles), fields }
}

/** Open shadow roots are searched this deep, as Bitwarden does (#4). */
export const MAX_SHADOW_DEPTH = 4

function candidateElements(root: ParentNode, depth = 0): FillableElement[] {
  const found = Array.from(root.querySelectorAll<FillableElement>('input, select'))
  if (depth >= MAX_SHADOW_DEPTH) {
    return found
  }
  for (const host of Array.from(root.querySelectorAll('*'))) {
    if (host.shadowRoot) {
      found.push(...candidateElements(host.shadowRoot, depth + 1))
    }
  }
  return found
}

// No word boundaries: textContent runs adjacent elements together ("newsletterSubscribe").
const NEWSLETTER = /newsletter|subscri(?:be|ption)|mailing.?list/i
const SIGN_IN_WORDS = /sign.?in|log.?in|password/i

/**
 * A footer "get our newsletter" form is an email box and a button, like an email-first
 * sign-in. Its own words tell them apart (Bitwarden #27): newsletter words and no sign-in
 * words means it is not a login.
 */
function isNewsletter(form: HTMLFormElement | null, roles: readonly FieldRole[]): boolean {
  if (form === null || roles.some((r) => r !== 'email' && r !== 'username')) {
    return false
  }
  const words = `${form.textContent ?? ''} ${form.getAttribute('action') ?? ''} ${form.id} ${form.className}`
  const buttons = Array.from(form.querySelectorAll('input[type=submit], button'))
    .map((b) => (b as HTMLInputElement).value ?? '')
    .join(' ')
  const text = `${words} ${buttons}`
  return NEWSLETTER.test(text) && !SIGN_IN_WORDS.test(text)
}

/**
 * Every form on the page that has at least one recognised field, plus one pseudo-form
 * (form: null) for recognised fields that sit outside any <form>, as SPA logins often do.
 */
export function detectForms(root: ParentNode): DetectedForm[] {
  const groups = new Map<HTMLFormElement | null, FillableElement[]>()
  for (const el of candidateElements(root)) {
    const key = el.form
    const list = groups.get(key) ?? []
    list.push(el)
    groups.set(key, list)
  }
  const out: DetectedForm[] = []
  for (const [form, els] of groups) {
    const detected = analyse(form, els)
    if (detected.fields.length > 0) {
      out.push(detected)
    }
  }
  return out
}

/** Detect one specific form (e.g. the one that just fired `submit`). */
export function detectForm(form: HTMLFormElement): DetectedForm {
  const els = Array.from(form.elements).filter(
    (e): e is FillableElement => e.tagName === 'INPUT' || e.tagName === 'SELECT'
  )
  return analyse(form, els)
}

/** The first field with any of `roles`, in document order. */
export function fieldFor(form: DetectedForm, ...roles: FieldRole[]): DetectedField | undefined {
  return form.fields.find((f) => roles.includes(f.role))
}

// ---- Save-prompt capture ------------------------------------------------------------------

export interface CapturedLogin {
  readonly username: string
  readonly password: string
  /** True for signup/change-password: the password is new and should replace or create. */
  readonly isNew: boolean
}

/**
 * What the user typed into a login-ish form, read at submit time. Null when there is no
 * non-empty password, or the form is not a login/signup/change-password form. The result
 * goes straight into a `saveLogin` frame and is then dropped; it is never stored or logged.
 */
export function captureSubmission(form: HTMLFormElement): CapturedLogin | null {
  const detected = detectForm(form)
  if (!['login', 'signup', 'change-password'].includes(detected.kind)) {
    return null
  }
  const pw = fieldFor(detected, 'new-password') ?? fieldFor(detected, 'current-password')
  const password = pw?.el.value ?? ''
  if (password === '') {
    return null
  }
  const user = fieldFor(detected, 'username') ?? fieldFor(detected, 'email')
  return {
    username: user?.el.value.trim() ?? '',
    password,
    isNew: detected.kind !== 'login'
  }
}

/** A form that makes a new password: where the vault can generate, fill and save one. */
export const isNewLoginForm = (kind: string): boolean =>
  kind === 'signup' || kind === 'change-password'

/**
 * Who a new login on this page is for: the sign-up or change-password form's username or email.
 * Read once, so the vault can save the password it just generated under it; never kept or
 * logged. Empty when the page has no such form or the field is blank.
 */
export function newLoginUsername(root: ParentNode): string {
  const form = detectForms(root).find((f) => isNewLoginForm(f.kind))
  const user = form && (fieldFor(form, 'username') ?? fieldFor(form, 'email'))
  return user?.el.value.trim() ?? ''
}

/** Words on the button that pays, for a checkout whose boxes sit in no submitted form. */
const PAY_WORDS =
  /\b(?:pay|buy|order|check.?out|purchase|subscribe|donate|book|continue|confirm|complete|save|submit|add.?card)\b/i
export const isPayButton = (el: Element): boolean =>
  PAY_WORDS.test(`${el.textContent ?? ''} ${(el as HTMLInputElement).value ?? ''}`)

/**
 * The card typed on this page, from every card box in it. Empty where a box is missing. Read once,
 * when the person pays; never stored or logged.
 */
export function captureCard(root: ParentNode, cardFrame = false): SubmittedCard {
  const fields = detectForms(root)
    .filter((form) => form.kind === 'card' || cardFrame)
    .flatMap((form) => form.fields)
  const read = (...roles: FieldRole[]): string =>
    fields.find((f) => roles.includes(f.role) && f.el.value.trim() !== '')?.el.value.trim() ?? ''
  const month = read('cc-exp-month')
  const year = read('cc-exp-year')
  return {
    number: read('cc-number'),
    expiry: read('cc-exp') || (month && year ? `${month}/${year}` : ''),
    cardholder: read('cc-name'),
    cvv: read('cc-csc')
  }
}

// ---- Snapshot for safety.ts ---------------------------------------------------------------

function effectiveOpacity(el: Element, win: Window): number {
  let opacity = 1
  for (let n: Element | null = el; n !== null; n = n.parentElement) {
    const v = Number.parseFloat(win.getComputedStyle(n).opacity)
    opacity *= Number.isNaN(v) ? 1 : v
  }
  return opacity
}

/** Hit-test at the field centre. Shadow roots retarget, so ask the field's own root. */
function hitIsSelf(el: Element, x: number, y: number): boolean {
  const root = el.getRootNode() as Document | ShadowRoot
  if (typeof root.elementFromPoint !== 'function') {
    return false
  }
  const hit = root.elementFromPoint(x, y)
  return hit !== null && (hit === el || el.contains(hit))
}

/**
 * Capture the plain-data view of one field that safety.ts judges. Thin by design: no
 * decisions here. Fails closed: no window means a zero snapshot that every rule refuses.
 */
export function snapshotField(el: FillableElement): FieldSnapshot {
  const win = el.ownerDocument.defaultView
  const r = el.getBoundingClientRect()
  const rect = { x: r.left, y: r.top, width: r.width, height: r.height }
  if (win === null) {
    return {
      rect,
      viewport: { width: 0, height: 0 },
      display: 'none',
      visibility: 'hidden',
      effectiveOpacity: 0,
      elementAtCentreIsSelf: false,
      disabled: el.disabled,
      readOnly: true
    }
  }
  const style = win.getComputedStyle(el)
  return {
    rect,
    viewport: { width: win.innerWidth, height: win.innerHeight },
    display: style.display,
    visibility: style.visibility,
    effectiveOpacity: effectiveOpacity(el, win),
    elementAtCentreIsSelf: hitIsSelf(el, rect.x + rect.width / 2, rect.y + rect.height / 2),
    disabled: el.disabled,
    readOnly: el instanceof win.HTMLInputElement ? el.readOnly : false
  }
}
