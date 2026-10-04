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

/** The form with the most fields this item can fill. Ties go to document order. */
function bestPlan(doc: Document, value: (role: FieldRole) => string | null) {
  let best: { form: DetectedForm; planned: Planned[] } | null = null
  for (const form of detectForms(doc.body ?? doc)) {
    const planned = plan(form, value)
    if (planned.length > (best?.planned.length ?? 0)) {
      best = { form, planned }
    }
  }
  return best
}

function formAction(form: HTMLFormElement | null): string | null {
  const raw = form?.getAttribute('action')
  return raw === null || raw === undefined ? null : (form?.action ?? null)
}

function write(
  doc: Document,
  best: { form: DetectedForm; planned: Planned[] },
  options: FillOptions
): FillOutcome {
  const snap = options.snapshot ?? snapshotField
  const url = doc.location?.href ?? ''
  const checked = best.planned.map((p) => ({ p, s: snap(p.field.el) }))
  const shown = checked.filter((c) => canFillField(c.s).ok)
  const first = checked[0] ? canFillField(checked[0].s) : null
  if (!shown.length && first && !first.ok) {
    return { ok: false, reason: first.reason }
  }
  const verdict = canFill({
    trigger: options.trigger,
    isTrusted: options.isTrusted,
    topUrl: url,
    frameUrl: url,
    formAction: formAction(best.form.form),
    alreadyFilled: false,
    fields: shown.map((c) => c.s)
  })
  if (!verdict.ok) {
    return { ok: false, reason: verdict.reason }
  }
  for (const { p } of shown) {
    setInputValue(p.field.el, p.value)
  }
  return { ok: true, filled: shown.length, formKind: best.form.kind }
}

/** Fill a saved item (login, card, identity) into the best matching form. */
export function fillItem(doc: Document, item: VaultItem, options: FillOptions): FillOutcome {
  const extras = options.totp ? { totp: options.totp } : {}
  const best = bestPlan(doc, (role) => valueForRole(item, role, extras))
  return best ? write(doc, best, options) : { ok: false, reason: 'no_matching_form' }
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
  const best = bestPlan(doc, (role) => (NEW_PASSWORD_ROLES.has(role) ? password : null))
  return best ? write(doc, best, options) : { ok: false, reason: 'no_matching_form' }
}

/** What fillable forms the page has, for the panel's "on this page" line. No values read. */
export function scanForms(doc: Document): DetectedForm['kind'][] {
  return detectForms(doc.body ?? doc)
    .map((f) => f.kind)
    .filter((k) => k !== 'unknown')
}
