// What the in-field dropdown says, and where the icon sits. Pure, so the wording and the
// geometry are tested without a page.

import { t } from '@offgrid/i18n'
import { GATE_STEP_LABEL, gateNotice, type GateStep } from '../vault/gate'
import type { PickerKind } from './picker'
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
export function noticeFor(m: InlineMatches, kind: PickerKind = 'login'): Notice | null {
  if (m.state === 'ready' && kind === 'card') {
    return m.count ? null : { text: t('No saved cards yet.'), action: 'open-panel' }
  }
  if (m.state === 'ready') {
    return m.count
      ? null
      : {
          text: m.site
            ? t('No saved logins for {0}.', m.site)
            : t('No saved logins for this site.'),
          action: 'open-panel'
        }
  }
  const gate = gateNotice(m.state)
  return gate ? { text: gate.text, action: gate.step } : null
}

/** The button's words. In a page, unlocking names where it happens. */
export function noticeActionLabel(action: NoticeAction): string {
  if (action === 'open-panel') {
    return t('Open vault')
  }
  return action === 'unlock' ? t('Unlock in Off Grid AI Desktop') : GATE_STEP_LABEL[action]
}

/** Steps after which the menu stays open and follows Desktop until the vault's state changes. */
export const followsDesktop = (action: NoticeAction): boolean =>
  action === 'unlock' || action === 'open-vault' || action === 'open-desktop'

/** The list heading, LastPass-style. */
/** The in-field menu's words for a suggested password. One place, so the view stays dumb. */
export const SUGGEST_COPY = {
  get heading() {
    return t('Suggested strong password')
  },
  get generating() {
    return t('Generating in Off Grid AI Desktop...')
  },
  get unavailable() {
    return t('Unlock your Off Grid AI vault to suggest a password.')
  },
  get crossSite() {
    return t('Password suggestions are not available in this frame.')
  },
  get fill() {
    return t('Fill')
  },
  get copy() {
    return t('Copy')
  },
  get copied() {
    return t('Copied')
  },
  get regenerate() {
    return t('Suggest another')
  },
  get customize() {
    return t('Customize\u2026')
  },
  get viewSaved() {
    return t('View saved logins for this site')
  },
  get length() {
    return t('Length')
  },
  get shorter() {
    return t('Shorter')
  },
  get longer() {
    return t('Longer')
  },
  get symbols() {
    return t('Symbols')
  },
  get digits() {
    return t('Numbers')
  },
  get upper() {
    return t('Uppercase')
  },
  get copyFailed() {
    return t('Could not copy here. Select the password and copy it.')
  },
  get openPanel() {
    return t('Open the Off Grid AI panel to see your saved logins.')
  }
} as const

export const SAVE_COPY = {
  get save() {
    return t('Save')
  },
  get update() {
    return t('Update')
  },
  get notNow() {
    return t('Not now')
  },
  get saved() {
    return t('Saved to your Off Grid AI vault.')
  },
  get username() {
    return t('Username')
  },
  get password() {
    return t('Password')
  },
  get show() {
    return t('Show')
  },
  get hide() {
    return t('Hide')
  },
  get emptyPassword() {
    return t('Enter the password to save.')
  },
  get number() {
    return t('Card number')
  },
  get expiry() {
    return t('Expiry date')
  },
  get cardholder() {
    return t('Name on card')
  },
  get cvv() {
    return t('Security code')
  },
  get cardIncomplete() {
    return t('Enter the card number and expiry date to save.')
  },
  get cardAway() {
    return t('Open Off Grid AI Desktop to save this card.')
  },
  get away() {
    return t('Open Off Grid AI Desktop to save this login.')
  },
  get openDesktop() {
    return t('Open Off Grid AI Desktop')
  }
} as const

/** The save offer's question. */
export function saveOfferText(o: {
  readonly site: string
  readonly username: string
  readonly update?: boolean
  /** Desktop did not answer: the question becomes what to do first. */
  readonly away?: boolean
}): string {
  // Whole sentences, so each language can order the name and the site its own way.
  const site = o.site || t('this site')
  if (o.away) {
    return o.username
      ? t('Open Off Grid AI Desktop to save this password for {0} on {1}.', o.username, site)
      : t('Open Off Grid AI Desktop to save this password on {0}.', site)
  }
  if (o.update) {
    return o.username
      ? t('Update the saved password for {0} on {1} in your Off Grid AI vault?', o.username, site)
      : t('Update the saved password on {0} in your Off Grid AI vault?', site)
  }
  return o.username
    ? t('Save this password for {0} on {1} to your Off Grid AI vault?', o.username, site)
    : t('Save this password on {0} to your Off Grid AI vault?', site)
}

/** The card offer's question. The number stays in the card's own field, not in the sentence. */
export function saveCardText(o: { readonly update?: boolean; readonly away?: boolean }): string {
  if (o.away) {
    return SAVE_COPY.cardAway
  }
  return o.update
    ? t('Update this saved card in your Off Grid AI vault?')
    : t('Save this card to your Off Grid AI vault?')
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
