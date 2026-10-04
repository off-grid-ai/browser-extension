// What the extension can use from the paired desktop, in words. Free gets chats and the
// user's connectors; Pro adds the vault and the desktop's native tools (mail, calendar and
// the rest), mirroring what Off Grid AI Desktop itself unlocks.

import type { LinkFeatures } from './link'

export interface FeatureRow {
  readonly label: string
  readonly on: boolean
  /** Why it is off, when it is. */
  readonly note?: string
}

const PRO_NOTE = 'Off Grid AI Pro'

export function featureRows(f: LinkFeatures): FeatureRow[] {
  const row = (label: string, on: boolean, offNote: string): FeatureRow =>
    on ? { label, on } : { label, on, note: offNote }
  return [
    row('Chats in the desktop chat list', f.chats, 'Off in the desktop'),
    row('Connectors', f.connectors, 'None set up'),
    row('Desktop tools', f.tools, f.pro ? 'None available' : PRO_NOTE),
    row('Vault', f.vault, f.pro ? 'Not set up' : PRO_NOTE)
  ]
}

/** The line under "Let Off Grid AI tasks use this browser". */
export function browserTasksHint(s: {
  mode: 'cdp' | 'page'
  granted: boolean
  desktopWants: boolean
}): string {
  if (!s.granted) {
    return s.mode === 'cdp'
      ? 'Off Grid AI Desktop can run web tasks here, signed in as you, in a tab it opens. Chrome shows its debugging bar while a task runs.'
      : 'Off Grid AI Desktop can run web tasks here, signed in as you, in a tab it opens. Needs access to all sites, as page reading does.'
  }
  return s.desktopWants
    ? 'On. Web tasks from Off Grid AI Desktop run in a tab of their own here. Your other tabs are never touched.'
    : 'Allowed. Turn on Tasks > Web Use > Default browser in Off Grid AI Desktop to use it.'
}
