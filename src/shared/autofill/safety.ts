// Autofill safety predicates: docs/VAULT_AUTOFILL.md §5 rules 2-8.
//
// These are the safety property. Nothing may put a credential into a page unless
// canFill() says ok, and every refusal carries a named reason so a test can assert WHICH
// rule fired. Pure: the DOM is read elsewhere (fields.ts snapshotField) into plain data, so
// each clickjacking variant is a data fixture here, not a browser setup.

import { httpsHost, isFillableUrl, isSameSite, parseOrigin } from './origin'

/**
 * Card processors that serve the card boxes from their own frame inside the shop's page: Stripe
 * (Elements, Checkout, billing), Braintree hosted fields, Adyen secured fields and Square. A card
 * goes into these frames whatever site they sit on - typing it in would send it to the same place -
 * and only a card does: a password or an address still needs a frame of the page's own site.
 */
const PAYMENT_FRAME_HOSTS: readonly RegExp[] = [
  /^js\.stripe\.com$/,
  /^assets\.braintreegateway\.com$/,
  /^checkoutshopper-live(?:-[a-z]+)?\.adyen\.com$/,
  /^web\.squarecdn\.com$/
]

/** An https frame of a card processor listed above. */
export function isPaymentFrame(frameUrl: string): boolean {
  const host = httpsHost(frameUrl)
  return host !== null && PAYMENT_FRAME_HOSTS.some((known) => known.test(host))
}

/** A card processor's frame in this document: its boxes cannot be read from here. */
export const holdsPaymentFrame = (root: ParentNode): boolean =>
  Array.from(root.querySelectorAll('iframe')).some((frame) => isPaymentFrame(frame.src))

/** Below this, a field is a 1px clickjacking target, not something a person can see. */
export const MIN_FIELD_SIZE_PX = 4
/** §5 rule 2: opacity must be strictly above this. */
export const MIN_OPACITY = 0.5

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Everything the visibility rule needs to know about one field, captured from the DOM. */
export interface FieldSnapshot {
  readonly rect: Rect
  readonly viewport: { readonly width: number; readonly height: number }
  readonly display: string
  readonly visibility: string
  /** Product of the element's and every ancestor's computed opacity. */
  readonly effectiveOpacity: number
  /** document.elementFromPoint at the rect centre is the field (or inside it). */
  readonly elementAtCentreIsSelf: boolean
  readonly disabled: boolean
  readonly readOnly: boolean
}

/**
 * How the fill was asked for. Only `user-action` (a click or shortcut in extension UI)
 * may fill. The rest exist so a caller cannot even express "fill on load" by omission.
 */
export type FillTrigger = 'user-action' | 'page-load' | 'dom-mutation' | 'focus' | 'timer'

export interface FillAttempt {
  readonly trigger: FillTrigger
  /** `event.isTrusted` of the event that started the fill. */
  readonly isTrusted: boolean
  /** URL of the top-level page. */
  readonly topUrl: string
  /** URL of the frame holding the fields (equal to topUrl when not in an iframe). */
  readonly frameUrl: string
  /** Resolved form action, or null when the fields are not in a form / have no action. */
  readonly formAction: string | null
  /**
   * The origin the desktop released this credential for. The fields' frame must be that very
   * origin, so a tab that changed site while the desktop answered never gets it.
   */
  readonly revealedFor?: string
  /** True once this credential has already been used for a fill. */
  readonly alreadyFilled: boolean
  /** What is being filled. Only a card may go into a card processor's frame. */
  readonly itemKind?: string
  readonly fields: readonly FieldSnapshot[]
}

export type RefusalReason =
  | 'not_user_initiated'
  | 'untrusted_event'
  | 'already_filled'
  | 'insecure_page'
  | 'cross_origin_frame'
  | 'cross_origin_form_action'
  | 'no_fields'
  | 'field_zero_size'
  | 'field_too_small'
  | 'field_display_none'
  | 'field_visibility_hidden'
  | 'field_transparent'
  | 'field_outside_viewport'
  | 'field_covered'
  | 'field_disabled'
  | 'wrong_site'

export type Verdict = { readonly ok: true } | { readonly ok: false; readonly reason: RefusalReason }

const OK: Verdict = { ok: true }
const no = (reason: RefusalReason): Verdict => ({ ok: false, reason })

// ---- Rule 2: never fill an invisible field ------------------------------------------------

function sizeVerdict(r: Rect): Verdict {
  if (!(r.width > 0) || !(r.height > 0)) {
    return no('field_zero_size')
  }
  if (r.width < MIN_FIELD_SIZE_PX || r.height < MIN_FIELD_SIZE_PX) {
    return no('field_too_small')
  }
  return OK
}

function styleVerdict(s: FieldSnapshot): Verdict {
  if (s.display === 'none') {
    return no('field_display_none')
  }
  if (s.visibility === 'hidden' || s.visibility === 'collapse') {
    return no('field_visibility_hidden')
  }
  if (!(s.effectiveOpacity > MIN_OPACITY)) {
    return no('field_transparent')
  }
  return OK
}

/** The field's centre must be inside the viewport (elementFromPoint only sees the viewport). */
export function isCentreInViewport(s: FieldSnapshot): boolean {
  const cx = s.rect.x + s.rect.width / 2
  const cy = s.rect.y + s.rect.height / 2
  return cx >= 0 && cy >= 0 && cx < s.viewport.width && cy < s.viewport.height
}

/** §5 rule 2, sized/styled/positioned. Separate from coverage so each reason is distinct. */
export function fieldVisibility(s: FieldSnapshot): Verdict {
  const size = sizeVerdict(s.rect)
  if (!size.ok) {
    return size
  }
  const style = styleVerdict(s)
  if (!style.ok) {
    return style
  }
  return isCentreInViewport(s) ? OK : no('field_outside_viewport')
}

/** §5 rule 2, overlay variant: something else is drawn over the field's centre. */
export function fieldCoverage(s: FieldSnapshot): Verdict {
  return s.elementAtCentreIsSelf ? OK : no('field_covered')
}

/** A disabled or read-only field is not one the user can type into, so not one we fill. */
export function fieldEditable(s: FieldSnapshot): Verdict {
  return s.disabled || s.readOnly ? no('field_disabled') : OK
}

/** Every field-level check, in a fixed order. */
export function canFillField(s: FieldSnapshot): Verdict {
  for (const check of [fieldVisibility, fieldCoverage, fieldEditable]) {
    const v = check(s)
    if (!v.ok) {
      return v
    }
  }
  return OK
}

// ---- Rules 3, 4, 5, 6, 7, 8 ---------------------------------------------------------------

/** §5 rule 7: filling is only ever a response to an explicit user action. */
export function triggerVerdict(trigger: FillTrigger): Verdict {
  return trigger === 'user-action' ? OK : no('not_user_initiated')
}

/** §5 rule 3: a synthetic event never fills. */
export function trustedVerdict(isTrusted: boolean): Verdict {
  return isTrusted === true ? OK : no('untrusted_event')
}

/** §5 rule 8: one credential, one fill. */
export function onceVerdict(alreadyFilled: boolean): Verdict {
  return alreadyFilled ? no('already_filled') : OK
}

/** §5 rule 6: https only, http allowed on loopback. Checked for the top page AND the frame. */
export function secureVerdict(topUrl: string, frameUrl: string): Verdict {
  return isFillableUrl(topUrl) && isFillableUrl(frameUrl) ? OK : no('insecure_page')
}

/** §5 rule 4: the frame must be same-origin, or same eTLD+1 at most, with the top page. */
export function frameVerdict(topUrl: string, frameUrl: string): Verdict {
  return isSameSite(topUrl, frameUrl) ? OK : no('cross_origin_frame')
}

/** A saved credential goes only to the origin it was released for. */
export function siteVerdict(frameUrl: string, revealedFor: string | undefined): Verdict {
  if (revealedFor === undefined) {
    return OK
  }
  return parseOrigin(frameUrl)?.origin === revealedFor ? OK : no('wrong_site')
}

/** Actions that do not navigate anywhere: the form is submitted by page script, if at all. */
const NON_NAVIGATING_ACTION = /^(?:javascript:|about:blank$|#)/i

/**
 * §5 rule 5: a form must not post to another site. Same eTLD+1 is allowed (SSO hosts such
 * as login.example.com posting to auth.example.com), a different site never is, and an
 * https page posting over plain http is refused as a downgrade.
 */
export function formActionVerdict(frameUrl: string, formAction: string | null): Verdict {
  if (formAction === null || formAction.trim() === '') {
    return OK
  }
  const action = formAction.trim()
  if (NON_NAVIGATING_ACTION.test(action)) {
    return OK
  }
  const target = parseOrigin(action)
  const page = parseOrigin(frameUrl)
  if (target === null || page === null) {
    return no('cross_origin_form_action')
  }
  if (page.protocol === 'https:' && target.protocol !== 'https:') {
    return no('cross_origin_form_action')
  }
  return isSameSite(page.origin, target.origin) ? OK : no('cross_origin_form_action')
}

/**
 * The gate. Rules run cheapest-first; the first failure wins and is reported by name.
 * Every field in the set must pass. fill.ts drops the fields that would fail (hidden,
 * covered, disabled) before calling this, so they are never written; this still refuses
 * any set that reaches it with one.
 */
export function canFill(attempt: FillAttempt): Verdict {
  // A card into Stripe's (or another processor's) frame on the page the card was released for.
  // The top page must still be that page; only the frame's own site is let go.
  const cardFrame = attempt.itemKind === 'card' && isPaymentFrame(attempt.frameUrl)
  const gates: readonly (() => Verdict)[] = [
    () => triggerVerdict(attempt.trigger),
    () => trustedVerdict(attempt.isTrusted),
    () => onceVerdict(attempt.alreadyFilled),
    () => secureVerdict(attempt.topUrl, attempt.frameUrl),
    () => (cardFrame ? OK : frameVerdict(attempt.topUrl, attempt.frameUrl)),
    () => siteVerdict(attempt.topUrl, attempt.revealedFor),
    () => (cardFrame ? OK : siteVerdict(attempt.frameUrl, attempt.revealedFor)),
    () => formActionVerdict(attempt.frameUrl, attempt.formAction),
    () => (attempt.fields.length === 0 ? no('no_fields') : OK)
  ]
  for (const gate of gates) {
    const v = gate()
    if (!v.ok) {
      return v
    }
  }
  for (const f of attempt.fields) {
    const v = canFillField(f)
    if (!v.ok) {
      return v
    }
  }
  return OK
}

// ---- Rule 8: drop the credential after one use --------------------------------------------

export interface OneShot<T> {
  /** The value on the first call, null on every call after. */
  take(): T | null
  /** Drop the value without using it (popup closed, fill refused). */
  discard(): void
  readonly spent: boolean
}

/** Hold a revealed credential for exactly one fill, then let it go. */
export function oneShot<T>(value: T): OneShot<T> {
  let held: T | null = value
  return {
    take() {
      const v = held
      held = null
      return v
    },
    discard() {
      held = null
    },
    get spent() {
      return held === null
    }
  }
}
