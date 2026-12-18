// Which fields get the in-field vault icon: the username and current-password boxes of a
// sign-in, including a one-field "email first" step like Google's, and the new and confirm
// password boxes of a sign-up or change-password form, where the menu suggests a strong
// password; and the card boxes of a payment form. Never an address field.

import { detectForms, type DetectedForm } from '../autofill/fields'

/** At or below this, a page has faded itself out: a sign that it is staging a clickjack. */
export const MIN_PAGE_OPACITY = 0.6

/** What the content script reads about its frame before drawing any icon. */
export interface FrameEnv {
  /** `location.protocol` of the frame. */
  readonly protocol: string
  /** `window.origin`: "null" in a sandboxed frame without allow-same-origin. */
  readonly origin: string
  /** The embedding <iframe> carries a sandbox attribute (when the parent lets us see it). */
  readonly sandboxed: boolean
  /** Computed opacity of <html> and <body>. */
  readonly htmlOpacity: number
  readonly bodyOpacity: number
  /** The document makes HTML elements (shared/dom/html-document.ts); not an SVG or XML file. */
  readonly html: boolean
}

/**
 * Whether the in-field icon may appear in this frame at all (Bitwarden #50, #60): HTML web pages
 * only, never a sandboxed frame, never a page that has faded its root out.
 */
export function inlineAllowed(env: FrameEnv): boolean {
  return (
    /^https?:$/.test(env.protocol) &&
    env.html &&
    env.origin !== 'null' &&
    !env.sandboxed &&
    env.htmlOpacity > MIN_PAGE_OPACITY &&
    env.bodyOpacity > MIN_PAGE_OPACITY
  )
}

const SIGN_IN_KINDS: ReadonlySet<DetectedForm['kind']> = new Set(['login', 'unknown'])
const SIGN_IN_ROLES = new Set(['username', 'current-password'])

export function signInFields(root: ParentNode): HTMLInputElement[] {
  const out: HTMLInputElement[] = []
  for (const form of detectForms(root)) {
    if (!SIGN_IN_KINDS.has(form.kind)) {
      continue
    }
    for (const field of form.fields) {
      const el = field.el as HTMLInputElement
      // No icon in a field the user cannot type into (Bitwarden #47).
      if (SIGN_IN_ROLES.has(field.role) && el.tagName === 'INPUT' && !el.readOnly && !el.disabled) {
        out.push(el)
      }
    }
  }
  return out
}

const NEW_PASSWORD_KINDS: ReadonlySet<DetectedForm['kind']> = new Set([
  'signup',
  'change-password',
  'unknown'
])
const NEW_PASSWORD_ROLES = new Set(['new-password', 'confirm-password'])

/** The boxes a new password goes into, where the menu suggests one. */
export function newPasswordFields(root: ParentNode): HTMLInputElement[] {
  const out: HTMLInputElement[] = []
  for (const form of detectForms(root)) {
    if (!NEW_PASSWORD_KINDS.has(form.kind)) {
      continue
    }
    for (const field of form.fields) {
      const el = field.el as HTMLInputElement
      if (
        NEW_PASSWORD_ROLES.has(field.role) &&
        el.tagName === 'INPUT' &&
        !el.readOnly &&
        !el.disabled
      ) {
        out.push(el)
      }
    }
  }
  return out
}

/**
 * The boxes a saved card goes into. A card processor's frame may hold one box alone (only the
 * expiry date, say), so there any card box counts (`cardFrame`).
 */
export function cardFields(root: ParentNode, cardFrame = false): HTMLInputElement[] {
  return detectForms(root)
    .filter((form) => form.kind === 'card' || cardFrame)
    .flatMap((form) => form.fields)
    .filter((field) => field.role.startsWith('cc-'))
    .map((field) => field.el as HTMLInputElement)
    .filter((el) => el.tagName === 'INPUT' && !el.readOnly && !el.disabled)
}
