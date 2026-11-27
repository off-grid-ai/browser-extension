// Filling a page: choose the form, pick the values, pass the safety gate, then write.
//
// Pure over a Document (jsdom-tested); the content script hands it `document`. A value only
// ever goes into a field the person can see and type in: a field that is hidden, clipped,
// covered or disabled is dropped from the set and never written. So a decoy form's hidden
// password box gets nothing, and a two-step sign in's hidden helper box (Google's email
// step has one) does not block filling the email. The page-level rules of canFill() still
// gate the whole fill.

import type { VaultItem } from '../vault/types'
import { setInputValue } from '../dom/input'
import {
  detectForms,
  snapshotField,
  type DetectedField,
  type DetectedForm,
  type FillableElement
} from './fields'
import type { FieldRole } from './field-roles'
import { valueForRole } from './fill-values'
import {
  canFill,
  canFillField,
  type FieldSnapshot,
  type FillTrigger,
  type RefusalReason
} from './safety'

export interface FillOptions {
  readonly trigger: FillTrigger
  readonly isTrusted: boolean
  readonly totp?: string
  /** The origin the saved item was released for; the page must still be that origin. */
  readonly revealedFor?: string
  /** Injected so tests can supply geometry jsdom does not have. */
  readonly snapshot?: (el: FillableElement) => FieldSnapshot
  /** From the in-field list: fill only the form holding this field (Bitwarden #31). */
  readonly within?: Element
  /** The kind of item filled; a card may go into a card processor's frame. */
  readonly itemKind?: VaultItem['kind']
}

export type FillOutcome =
  | {
      readonly ok: true
      readonly filled: number
      readonly formKind: DetectedForm['kind']
      readonly origin: string
    }
  | { readonly ok: false; readonly reason: RefusalReason | 'no_matching_form' }

type Planned = { readonly field: DetectedField; readonly value: string }

/** The fields of one form this item has values for. */
function plan(form: DetectedForm, value: (role: FieldRole) => string | null): Planned[] {
  return form.fields.flatMap((field) => {
    const v = value(field.role)
    return v === null ? [] : [{ field, value: v }]
  })
}

type Checked = Planned & { readonly snap: FieldSnapshot }
type Candidate = { form: DetectedForm; fields: Checked[] }
type Choice = Candidate | { reason: RefusalReason } | null

/** More usable fields wins; on a tie a sign-in beats a sign-up (Bitwarden #30). */
function beats(a: Candidate, b: Candidate | null): boolean {
  if (b === null || a.fields.length !== b.fields.length) {
    return a.fields.length > (b?.fields.length ?? 0)
  }
  return a.form.kind === 'login' && b.form.kind !== 'login'
}

const holds = (form: DetectedForm, el: Element): boolean =>
  form.fields.some((f) => f.el === el) || (form.form?.contains(el) ?? false)

/**
 * The form with the most fields this item can fill that the person can see and type in.
 * Ties go to document order. Counting only those fields matters: a two-step sign in keeps a
 * hidden copy of the previous step's field (Google's password page holds a hidden email box),
 * and that form must not win over the visible password box. When no form has a usable
 * field, the reason for the first one comes back instead.
 */
function choose(
  doc: Document,
  value: (role: FieldRole) => string | null,
  how: { snap: (el: FillableElement) => FieldSnapshot; within: Element | undefined }
): Choice {
  const { snap, within } = how
  let best: Candidate | null = null
  let refused: RefusalReason | null = null
  const forms = detectForms(doc.body ?? doc)
  for (const form of within ? forms.filter((f) => holds(f, within)) : forms) {
    const fields: Checked[] = []
    for (const p of plan(form, value)) {
      const s = snap(p.field.el)
      const verdict = canFillField(s)
      if (verdict.ok) {
        fields.push({ ...p, snap: s })
      } else {
        refused ??= verdict.reason
      }
    }
    if (fields.length > 0 && beats({ form, fields }, best)) {
      best = { form, fields }
    }
  }
  return best ?? (refused ? { reason: refused } : null)
}

function formAction(form: HTMLFormElement | null): string | null {
  const raw = form?.getAttribute('action')
  return raw === null || raw === undefined ? null : (form?.action ?? null)
}

/** The minimum of a window the top-page lookup reads; tests pass a plain object. */
export interface FrameWindow {
  readonly top: FrameWindow | null
  readonly location: { readonly href: string; readonly ancestorOrigins?: ArrayLike<string> }
}

/**
 * The URL of the page at the top of the tab, as far as this frame can know it: itself when it is
 * the top, the top's URL when the top is same-origin, else the top's origin (Chrome's
 * ancestorOrigins). Empty when it cannot be known (cross-origin in Firefox), and an empty top URL
 * never passes the frame rule, so an unknown parent never gets credentials.
 */
export function topPageUrl(win: FrameWindow | null): string {
  if (!win) {
    return ''
  }
  if (!win.top || win.top === win) {
    return win.location.href
  }
  try {
    const href = win.top.location.href
    if (href) {
      return href
    }
  } catch {
    // Cross-origin top: its location cannot be read from here.
  }
  const origins = win.location.ancestorOrigins
  const topOrigin = origins && origins.length > 0 ? origins[origins.length - 1] : undefined
  return topOrigin && topOrigin !== 'null' ? `${topOrigin}/` : ''
}

function fillChoice(doc: Document, choice: Choice, options: FillOptions): FillOutcome {
  if (choice === null) {
    return { ok: false, reason: 'no_matching_form' }
  }
  if ('reason' in choice) {
    return { ok: false, reason: choice.reason }
  }
  const url = doc.location?.href ?? ''
  const verdict = canFill({
    trigger: options.trigger,
    isTrusted: options.isTrusted,
    topUrl: topPageUrl(doc.defaultView as unknown as FrameWindow | null),
    frameUrl: url,
    formAction: formAction(choice.form.form),
    ...(options.revealedFor === undefined ? {} : { revealedFor: options.revealedFor }),
    alreadyFilled: false,
    ...(options.itemKind === undefined ? {} : { itemKind: options.itemKind }),
    fields: choice.fields.map((f) => f.snap)
  })
  if (!verdict.ok) {
    return { ok: false, reason: verdict.reason }
  }
  for (const f of choice.fields) {
    setInputValue(f.field.el, f.value)
  }
  return {
    ok: true,
    filled: choice.fields.length,
    formKind: choice.form.kind,
    origin: doc.location.origin
  }
}

/** Fill a saved item (login, card, identity, authenticator code) into the best matching form. */
export function fillItem(doc: Document, item: VaultItem, options: FillOptions): FillOutcome {
  const extras = options.totp ? { totp: options.totp } : {}
  const how = { snap: options.snapshot ?? snapshotField, within: options.within }
  return fillChoice(
    doc,
    choose(doc, (role) => valueForRole(item, role, extras), how),
    { ...options, itemKind: item.kind }
  )
}

const NEW_PASSWORD_ROLES: ReadonlySet<FieldRole> = new Set([
  'new-password',
  'confirm-password'
] as FieldRole[])

/** Fill a generated password into a sign-up or change-password form's new-password boxes. */
export function fillNewPassword(
  doc: Document,
  password: string,
  options: FillOptions
): FillOutcome {
  const how = { snap: options.snapshot ?? snapshotField, within: options.within }
  const value = (role: FieldRole) => (NEW_PASSWORD_ROLES.has(role) ? password : null)
  return fillChoice(doc, choose(doc, value, how), options)
}

/** What fillable forms the page has, for the panel's "on this page" line. No values read. */
export function scanForms(doc: Document): DetectedForm['kind'][] {
  return detectForms(doc.body ?? doc)
    .map((f) => f.kind)
    .filter((k) => k !== 'unknown')
}
