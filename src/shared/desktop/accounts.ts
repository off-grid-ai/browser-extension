// The desktop's connected accounts (Google, Microsoft, Obsidian vaults, work tools), as the
// Connectors tab shows them. Pure. The desktop marks a connector as an account (liveOnly) and
// says how it stands; accounts are signed in to on the desktop, never from the browser.

import type { ConnectorsSettings } from '../bridge/settings'

export type DesktopConnector = ConnectorsSettings['connectors'][number]

/** Accounts first, by name as the desktop lists them; then plain web connectors. */
export function splitAccounts(list: readonly DesktopConnector[]): {
  accounts: DesktopConnector[]
  connectors: DesktopConnector[]
} {
  return {
    accounts: list.filter((c) => c.liveOnly === true),
    connectors: list.filter((c) => c.liveOnly !== true)
  }
}

const MAX_SERVICES = 8
const names = (list: readonly string[] | undefined): string =>
  (list ?? [])
    .filter((s) => typeof s === 'string' && s.length > 0 && s.length <= 40)
    .slice(0, MAX_SERVICES)
    .join(', ')

/** One line saying how an account stands and what it reads. */
export function accountStatus(c: DesktopConnector): string {
  if (c.health === 'needs-sign-in') {
    return 'Sign in again in Off Grid AI Desktop, Integrations.'
  }
  if (c.health === 'off' || !c.enabled) {
    return 'Turned off'
  }
  const reads = names(c.services)
  return reads ? `Reads ${reads}` : 'Connected'
}

/** What the account was not granted at sign-in, or ''. */
export function accountMissing(c: DesktopConnector): string {
  const missing = names(c.missing)
  return missing && c.health !== 'needs-sign-in' ? `Not granted: ${missing}` : ''
}

/** How many accounts need a new sign-in, as a short line, or ''. */
export function accountsAttention(accounts: readonly DesktopConnector[]): string {
  const n = accounts.filter((a) => a.health === 'needs-sign-in').length
  if (n === 0) {
    return ''
  }
  return n === 1 ? '1 account needs a new sign-in.' : `${n} accounts need a new sign-in.`
}
