// What a control on the page still needs before it will do anything: disabled, required,
// rejected, or (for a password) filled at all. A submit that does nothing usually means one of
// these, and the model cannot see it otherwise. Also which fields the agent never types into.
// Pure over the DOM, so jsdom tests cover it.

export interface FieldState {
  /** The page needs this field before it submits (required or aria-required). */
  readonly required?: boolean
  /** The page or the browser rejects what the field holds now. */
  readonly invalid?: boolean
  /** A password field holds something. Only emptiness is read, never the value. */
  readonly filled?: boolean
}

/**
 * Disabled the way a person sees it: the attribute, a disabled fieldset, or aria-disabled on
 * a custom button. A click on one does nothing, so the agent must know before it clicks.
 */
export function isDisabled(el: Element): boolean {
  return el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true'
}

export const FIELD_TAGS: ReadonlySet<string> = new Set(['input', 'textarea', 'select'])
const NOT_FIELDS: ReadonlySet<string> = new Set([
  'submit',
  'button',
  'reset',
  'image',
  'checkbox',
  'radio'
])

export function fieldState(el: Element, type: string | undefined): FieldState {
  if (!FIELD_TAGS.has(el.tagName.toLowerCase()) || NOT_FIELDS.has(type ?? '')) {
    return {}
  }
  const field = el as HTMLInputElement
  const hasValue = field.value !== ''
  const required = field.required || el.getAttribute('aria-required') === 'true'
  // An empty required field is shown by `required` and no value; invalid is for content the
  // page rejected, or a field the page itself marked.
  const rejected = hasValue && field.validity !== undefined && !field.validity.valid
  const invalid = el.getAttribute('aria-invalid') === 'true' || rejected
  return {
    ...(required ? { required } : {}),
    ...(invalid ? { invalid } : {}),
    ...(type === 'password' && hasValue ? { filled: true } : {})
  }
}

/** Codes, cards and CAPTCHAs, as the desktop matches them (isPrivateSemanticTarget). */
const SENSITIVE =
  /password|passcode|one[- ]?time|verification code|\botp\b|captcha|card number|cvv|cvc|security code/i
const SENSITIVE_AUTOCOMPLETE = /one-time-code|cc-(number|csc|exp)|current-password|new-password/

/** Fields whose entry stays with the user, whatever the model asks. `label`: its visible name. */
export function isSensitiveField(el: HTMLInputElement, label: string): boolean {
  if (el.type === 'password' || SENSITIVE_AUTOCOMPLETE.test(el.autocomplete ?? '')) {
    return true
  }
  const described = [label, el.name, el.id.replace(/[-_]/g, ' '), el.placeholder ?? ''].join(' ')
  return SENSITIVE.test(described)
}
