// What the in-field dropdown says, and where the icon sits. Pure, so the wording and the
// geometry are tested without a page.

import { GATE_STEP_LABEL, gateNotice, type GateStep } from '../vault/gate'
import type { InlineGeneration, InlineMatches } from './contracts'

export interface Rect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export const ICON = 20
const INSET = 8

/** The icon sits inside the field's right edge, vertically centred. Null if the field is too small. */
export function iconRect(field: Rect): Rect | null {
  if (field.width < ICON * 3 || field.height < ICON - 4) {
    return null
  }
  return {
    left: field.left + field.width - ICON - INSET,
    top: field.top + (field.height - ICON) / 2,
    width: ICON,
    height: ICON
  }
}

/** The list opens under the field, or above it when there is no room below. */
export function listRect(field: Rect, viewportHeight: number, listHeight: number): Rect {
  const below = field.top + field.height + 4
  const top = below + listHeight > viewportHeight ? Math.max(4, field.top - listHeight - 4) : below
  return { left: field.left, top, width: Math.max(field.width, 280), height: listHeight }
}

/** What the notice's one button does: the vault's own step, or the panel's vault for this site. */
export type NoticeAction = GateStep | 'open-panel'

export interface Notice {
  readonly text: string
  /** The one action, when there is one. */
  readonly action?: NoticeAction
}

/** What to say when there are no accounts to list, with the next step. Null means stay quiet. */
export function noticeFor(m: InlineMatches): Notice | null {
  if (m.state === 'ready') {
    return m.count
      ? null
      : { text: `No saved logins for ${m.site || 'this site'}.`, action: 'open-panel' }
  }
  const gate = gateNotice(m.state)
  return gate ? { text: gate.text, action: gate.step } : null
}

/** The button's words. In a page, unlocking names where it happens. */
export function noticeActionLabel(action: NoticeAction): string {
  if (action === 'open-panel') {
    return 'Open vault'
  }
  return action === 'unlock' ? 'Unlock in Off Grid AI Desktop' : GATE_STEP_LABEL[action]
}

/** Steps after which the menu stays open and follows Desktop until the vault's state changes. */
export const followsDesktop = (action: NoticeAction): boolean =>
  action === 'unlock' || action === 'open-vault' || action === 'open-desktop'

/** The list heading, LastPass-style. */
/** The in-field menu's words for a suggested password. One place, so the view stays dumb. */
export const SUGGEST_COPY = {
  heading: 'Suggested strong password',
  generating: 'Generating in Off Grid AI Desktop...',
  unavailable: 'Unlock your Off Grid AI vault to suggest a password.',
  crossSite: 'Password suggestions are not available in this frame.',
  fill: 'Fill',
  copy: 'Copy',
  copied: 'Copied',
  regenerate: 'Suggest another',
  customize: 'Customize\u2026',
  viewSaved: 'View saved logins for this site',
  length: 'Length',
  shorter: 'Shorter',
  longer: 'Longer',
  symbols: 'Symbols',
  digits: 'Numbers',
  upper: 'Uppercase',
  copyFailed: 'Could not copy here. Select the password and copy it.',
  openPanel: 'Open the Off Grid AI panel to see your saved logins.'
} as const

export const SAVE_COPY = {
  save: 'Save',
  update: 'Update',
  notNow: 'Not now',
  saved: 'Saved to your Off Grid AI vault.',
  username: 'Username',
  password: 'Password',
  show: 'Show',
  hide: 'Hide',
  emptyPassword: 'Enter the password to save.',
  away: 'Open Off Grid AI Desktop to save this login.',
  openDesktop: 'Open Off Grid AI Desktop'
} as const

/** The save offer's question. */
export function saveOfferText(o: {
  readonly site: string
  readonly username: string
  readonly update?: boolean
  /** Desktop did not answer: the question becomes what to do first. */
  readonly away?: boolean
}): string {
  const who = o.username ? ` for ${o.username}` : ''
  const site = o.site || 'this site'
  if (o.away) {
    return `Open Off Grid AI Desktop to save this password${who} on ${site}.`
  }
  return o.update
    ? `Update the saved password${who} on ${site} in your Off Grid AI vault?`
    : `Save this password${who} on ${site} to your Off Grid AI vault?`
}

/** Failed requests have a message and no password to fill or copy. */
export function suggestionFor(result: InlineGeneration | null): {
  password: string
  note: string | undefined
} {
  return result && 'password' in result && result.password
    ? { password: result.password, note: undefined }
    : { password: '', note: result && 'note' in result ? result.note : SUGGEST_COPY.unavailable }
}
