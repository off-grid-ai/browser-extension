// Browser extension features require Off Grid AI Pro on the paired desktop.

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
    row(
      'Chats in the desktop chat list',
      f.pro && f.chats,
      f.pro ? 'Off in the desktop' : PRO_NOTE
    ),
    row('Connectors', f.pro && f.connectors, f.pro ? 'None set up' : PRO_NOTE),
    row('Desktop tools', f.pro && f.tools, f.pro ? 'None available' : PRO_NOTE),
    row('Vault', f.pro && f.vault, f.pro ? 'Not set up' : PRO_NOTE)
  ]
}

/** The line under "Let Off Grid AI tasks use this browser". */
export function browserTasksHint(s: { granted: boolean; desktopWants: boolean }): string {
  if (!s.granted) {
    return 'Off Grid AI Desktop can run web tasks here, signed in as you, in a tab it opens. Needs access to all sites, as page reading does.'
  }
  return s.desktopWants
    ? 'On. Web tasks from Off Grid AI Desktop run in a tab of their own here. Your other tabs are never touched.'
    : 'Allowed. Turn on Tasks > Web Use > Default browser in Off Grid AI Desktop to use it.'
}
