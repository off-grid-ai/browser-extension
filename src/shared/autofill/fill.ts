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
  /** Injected so tests can supply geometry jsdom does not have. */
  readonly snapshot?: (el: FillableElement) => FieldSnapshot
}

export type FillOutcome =
  | { readonly ok: true; readonly filled: number; readonly formKind: DetectedForm['kind'] }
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
type Choice = { form: DetectedForm; fields: Checked[] } | { reason: RefusalReason } | null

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
  snap: (el: FillableElement) => FieldSnapshot
): Choice {
  let best: { form: DetectedForm; fields: Checked[] } | null = null
  let refused: RefusalReason | null = null
  for (const form of detectForms(doc.body ?? doc)) {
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
    if (fields.length > (best?.fields.length ?? 0)) {
      best = { form, fields }
    }
  }
  return best ?? (refused ? { reason: refused } : null)
}

function formAction(form: HTMLFormElement | null): string | null {
  const raw = form?.getAttribute('action')
  return raw === null || raw === undefined ? null : (form?.action ?? null)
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
    topUrl: url,
    frameUrl: url,
    formAction: formAction(choice.form.form),
    alreadyFilled: false,
    fields: choice.fields.map((f) => f.snap)
  })
  if (!verdict.ok) {
    return { ok: false, reason: verdict.reason }
  }
  for (const f of choice.fields) {
    setInputValue(f.field.el, f.value)
  }
  return { ok: true, filled: choice.fields.length, formKind: choice.form.kind }
}

/** Fill a saved item (login, card, identity) into the best matching form. */
export function fillItem(doc: Document, item: VaultItem, options: FillOptions): FillOutcome {
  const extras = options.totp ? { totp: options.totp } : {}
  const snap = options.snapshot ?? snapshotField
  return fillChoice(
    doc,
    choose(doc, (role) => valueForRole(item, role, extras), snap),
    options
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
  const snap = options.snapshot ?? snapshotField
  const value = (role: FieldRole) => (NEW_PASSWORD_ROLES.has(role) ? password : null)
  return fillChoice(doc, choose(doc, value, snap), options)
}

/** What fillable forms the page has, for the panel's "on this page" line. No values read. */
export function scanForms(doc: Document): DetectedForm['kind'][] {
  return detectForms(doc.body ?? doc)
    .map((f) => f.kind)
    .filter((k) => k !== 'unknown')
}
