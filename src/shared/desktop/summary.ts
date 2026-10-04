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
