// Which fields get the in-field vault icon: the username and current-password boxes of a
// sign-in, including a one-field "email first" step like Google's. Never a sign-up or
// change-password form (the generator serves those), never a card or address field.

import { detectForms, type DetectedForm } from '../autofill/fields'

const SIGN_IN_KINDS: ReadonlySet<DetectedForm['kind']> = new Set(['login', 'unknown'])
const SIGN_IN_ROLES = new Set(['username', 'current-password'])

export function signInFields(root: ParentNode): HTMLInputElement[] {
  const out: HTMLInputElement[] = []
  for (const form of detectForms(root)) {
    if (!SIGN_IN_KINDS.has(form.kind)) {
      continue
    }
    for (const field of form.fields) {
      if (SIGN_IN_ROLES.has(field.role) && field.el.tagName === 'INPUT') {
        out.push(field.el as HTMLInputElement)
      }
    }
  }
  return out
}
