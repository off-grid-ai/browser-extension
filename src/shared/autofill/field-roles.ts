// Field role classification: what is this input for?
//
// `autocomplete` tokens first (the page author told us), then heuristics over type, name,
// id, label, aria-label and placeholder. Works on a real Element; it only reads attributes,
// so jsdom tests exercise it fully.

export const FIELD_ROLES = [
  'username',
  'email',
  'password',
  'current-password',
  'new-password',
  'confirm-password',
  'one-time-code',
  'cc-name',
  'cc-number',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-csc',
  'cc-type',
  'name',
  'given-name',
  'family-name',
  'organization',
  'tel',
  'address-line1',
  'address-line2',
  'address-level2',
  'address-level1',
  'postal-code',
  'country'
] as const
export type FieldRole = (typeof FIELD_ROLES)[number]

/**
 * Input types we will ever classify. Everything else (hidden, checkbox, submit, search, url,
 * date, ...) is ignored, as Bitwarden does: a search or URL box is never a sign-in field.
 */
const TEXTUAL_TYPES = new Set(['', 'text', 'email', 'tel', 'password', 'number'])

/** Fields that are never filled, whatever else they say: captchas, search, forgot links. */
const IGNORED = /\b(?:captcha|find.?anything|forgot|search|query|find)\b/

/** Named like a password on a type=text box (a "show password" toggle), but not a hint. */
const PASSWORD_HINT = /\b(?:pass.?word|passwd|pwd|pass.?phrase)\b/
const NOT_A_PASSWORD = /\b(?:hint|reminder|captcha|forgot|strength)\b/

/** autocomplete tokens that map to a role under a different name. */
const AUTOCOMPLETE_ALIASES: Readonly<Record<string, FieldRole>> = {
  'street-address': 'address-line1',
  'country-name': 'country',
  'tel-national': 'tel',
  'cc-given-name': 'cc-name',
  'cc-family-name': 'cc-name',
  'cc-csc': 'cc-csc',
  webauthn: 'username'
}

function isFieldRole(token: string): token is FieldRole {
  return (FIELD_ROLES as readonly string[]).includes(token)
}

/**
 * Role from the autocomplete attribute, per the HTML spec's token grammar: optional
 * `section-*`, optional shipping/billing, optional home/work/mobile/fax/pager, then the
 * field name, then optional `webauthn`. `off`/`on` carry no role.
 */
export function roleFromAutocomplete(value: string | null): FieldRole | null {
  if (value === null) {
    return null
  }
  const tokens = value
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t !== '' && t !== 'webauthn')
  const last = tokens[tokens.length - 1]
  if (last === undefined) {
    return null
  }
  if (isFieldRole(last)) {
    return last
  }
  return AUTOCOMPLETE_ALIASES[last] ?? null
}

/** Heuristic patterns, tried in order. First match wins, so specific beats generic. */
const ONE_TIME_CODE = /\b(?:otp|one.?time|2fa|mfa|totp|verification.?code|auth.?code)\b/

const HINT_PATTERNS: readonly (readonly [FieldRole, RegExp])[] = [
  ['one-time-code', ONE_TIME_CODE],
  ['cc-csc', /\b(?:cvv2?|cvc2?|csc|security.?code|card.?code|ccv)\b/],
  ['cc-number', /\b(?:card.?number|cc.?num(?:ber)?|credit.?card|card.?no|ccnumber|cardnumber)\b/],
  ['cc-exp-month', /\b(?:exp(?:iry|iration)?.?(?:month|mm)|cc.?month|card.?month)\b/],
  ['cc-exp-year', /\b(?:exp(?:iry|iration)?.?(?:year|yy(?:yy)?)|cc.?year|card.?year)\b/],
  ['cc-exp', /\b(?:exp(?:iry|iration)?(?:.?date)?|mm.?\/?.?yy|valid.?thru)\b/],
  ['cc-name', /\b(?:name.?on.?card|card.?holder|cardholder|cc.?name)\b/],
  ['email', /\b(?:e.?mail)\b/],
  ['username', /\b(?:user.?name|user.?id|login|account.?name|userid|uname)\b/],
  ['postal-code', /\b(?:zip|postal|postcode|post.?code|pin.?code)\b/],
  ['address-line2', /\b(?:address.?(?:line)?.?2|addr2|apt|suite|unit)\b/],
  ['address-line1', /\b(?:address.?(?:line)?.?1?|addr1?|street)\b/],
  ['address-level2', /\b(?:city|town|locality|suburb)\b/],
  ['address-level1', /\b(?:state|province|region|county)\b/],
  ['country', /\b(?:country)\b/],
  ['tel', /\b(?:phone|tel|mobile|cell)\b/],
  ['organization', /\b(?:company|organi[sz]ation|business)\b/],
  ['given-name', /\b(?:first.?name|given.?name|fname|forename)\b/],
  ['family-name', /\b(?:last.?name|family.?name|surname|lname)\b/],
  ['name', /\b(?:full.?name|your.?name|name)\b/]
]

/** Words that name a card's security code and nothing else. */
const CARD_CODE = /\b(?:cvv2?|cvc2?|csc|card.?(?:security|verification).?code)\b/

const PASSWORD_PATTERNS: readonly (readonly [FieldRole, RegExp])[] = [
  ['confirm-password', /\b(?:confirm|repeat|retype|re.?enter|again|verify|password.?2|pass2)\b/],
  ['current-password', /\b(?:current|old|existing)\b/],
  ['new-password', /\b(?:new|create|choose|set)\b/]
]

function labelText(el: Element): string {
  const parts: string[] = []
  const labels = (el as HTMLInputElement).labels
  if (labels) {
    for (const l of Array.from(labels)) {
      parts.push(l.textContent ?? '')
    }
  }
  const labelledBy = el.getAttribute('aria-labelledby')
  if (labelledBy) {
    for (const id of labelledBy.split(/\s+/)) {
      parts.push(el.ownerDocument.getElementById(id)?.textContent ?? '')
    }
  }
  return parts.join(' ')
}

/**
 * Lowercased "hint" text for heuristics. camelCase and snake_case are split into words so
 * `\b` patterns see `card number` in `cardNumber` and `card_number`.
 */
export function fieldHints(el: Element): string {
  const raw = [
    el.getAttribute('name'),
    el.getAttribute('id'),
    el.getAttribute('aria-label'),
    el.getAttribute('placeholder'),
    labelText(el)
  ]
    .filter((s): s is string => typeof s === 'string' && s !== '')
    .join(' ')
  return raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-[\]]+/g, ' ')
    .toLowerCase()
}

/** True for <input> types and <select>s worth classifying. */
export function isCandidateField(el: Element): boolean {
  const tag = el.tagName.toLowerCase()
  if (tag === 'select') {
    return true
  }
  if (tag !== 'input') {
    return false
  }
  const type = (el.getAttribute('type') ?? '').toLowerCase()
  return TEXTUAL_TYPES.has(type)
}

function inputType(el: Element): string {
  return (el.getAttribute('type') ?? '').toLowerCase()
}

function passwordRole(el: Element, hints: string): FieldRole {
  const fromAc = roleFromAutocomplete(el.getAttribute('autocomplete'))
  if (fromAc === 'current-password' || fromAc === 'new-password') {
    return fromAc
  }
  // A masked security-code box is common on payment forms. Only a card's code goes into it.
  if (fromAc === 'cc-csc' || (fromAc === null && CARD_CODE.test(hints))) {
    return 'cc-csc'
  }
  for (const [role, re] of PASSWORD_PATTERNS) {
    if (re.test(hints)) {
      return role
    }
  }
  return 'password'
}

/**
 * Classify one field. Null when it is not a candidate or nothing identifies it. A
 * type=password input is always some password role, whatever its autocomplete claims, so
 * a page cannot get a username or card number typed into a masked box it labels oddly.
 */
export function classifyField(el: Element): FieldRole | null {
  if (!isCandidateField(el)) {
    return null
  }
  const hints = fieldHints(el)
  const fromAc = roleFromAutocomplete(el.getAttribute('autocomplete'))
  if (fromAc === null && IGNORED.test(hints)) {
    return null
  }
  // TOTP keywords make a code field, never a password (name=totp_password). A masked box
  // named like a code is neither: no password goes into it, and no code without the token.
  if (fromAc === 'one-time-code') {
    return 'one-time-code'
  }
  if (ONE_TIME_CODE.test(hints)) {
    return inputType(el) === 'password' ? null : 'one-time-code'
  }
  if (inputType(el) === 'password') {
    return passwordRole(el, hints)
  }
  // A non-password input may still carry a password token: "show password" toggles flip
  // type=password to type=text and keep autocomplete. Trust the token there.
  if (fromAc !== null) {
    return fromAc
  }
  if (inputType(el) === 'email') {
    return 'email'
  }
  if (PASSWORD_HINT.test(hints) && !NOT_A_PASSWORD.test(hints)) {
    return passwordRole(el, hints)
  }
  const matched = HINT_PATTERNS.find(([, re]) => re.test(hints))
  return matched?.[0] ?? (inputType(el) === 'tel' ? 'tel' : null)
}

export function isPasswordRole(role: FieldRole): boolean {
  return (
    role === 'password' ||
    role === 'current-password' ||
    role === 'new-password' ||
    role === 'confirm-password'
  )
}
