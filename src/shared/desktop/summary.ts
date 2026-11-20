// Browser extension features require Off Grid AI Pro on the paired desktop. Each off row says
// why from what the desktop and this browser report, and where to fix it when it can be fixed.
//
// The desktop's flags (desktop bridge-electron.ts features()): chats is Pro; tools and connectors
// are Pro plus at least one installed; vault and writing are Pro plus the Pro build's handler,
// so a Pro desktop without one is an older build; browserTasks is Pro plus Tasks > Web Use >
// Browser set to Default browser.

import type { VaultState } from '../vault/types'
import type { LinkFeatures } from './link'

/** Where an off row's step goes: the panel's Vault screen or a Settings tab. */
export type FeatureStep = 'vault' | 'connectors' | 'tasks'

export interface FeatureRow {
  readonly label: string
  readonly on: boolean
  /** Why it is off, when it is. */
  readonly note?: string
  /** What to do about it, when this panel can take the user there. */
  readonly step?: { readonly label: string; readonly to: FeatureStep }
}

/** What this browser knows beyond the desktop's flags. */
export interface FeatureFacts {
  /** The vault's own status call; null while unknown. */
  readonly vault: VaultState | null
  /** All-sites access, which web tasks in this browser need. */
  readonly allSites: boolean
}

const PRO_NOTE = 'Off Grid AI Pro'
const UPDATE_NOTE = 'Update Off Grid AI Desktop'

export function featureRows(f: LinkFeatures, facts: FeatureFacts): FeatureRow[] {
  const on = (label: string): FeatureRow => ({ label, on: true })
  const off = (label: string, note: string, step?: FeatureRow['step']): FeatureRow =>
    step ? { label, on: false, note, step } : { label, on: false, note }
  const flag = (label: string, value: boolean | undefined, why: () => FeatureRow): FeatureRow =>
    !f.pro ? off(label, PRO_NOTE) : value ? on(label) : why()

  const vault = (): FeatureRow => {
    const label = 'Vault'
    if (!f.pro) {
      return off(label, PRO_NOTE)
    }
    if (!f.vault) {
      return off(label, UPDATE_NOTE)
    }
    return facts.vault === 'not_initialized'
      ? off(label, 'Not set up', { label: 'Set up', to: 'vault' })
      : on(label)
  }
  const webTasks = (): FeatureRow => {
    const label = 'Web tasks in this browser'
    if (!f.pro) {
      return off(label, PRO_NOTE)
    }
    if (!f.browserTasks) {
      return off(label, 'Desktop uses its own browser', { label: 'Change', to: 'tasks' })
    }
    return facts.allSites
      ? on(label)
      : off(label, 'Needs site access', { label: 'Allow', to: 'tasks' })
  }

  return [
    flag('Chats in the desktop chat list', f.chats, () =>
      off('Chats in the desktop chat list', UPDATE_NOTE)
    ),
    flag('Connectors', f.connectors, () =>
      off('Connectors', 'None set up', { label: 'Add', to: 'connectors' })
    ),
    flag('Desktop tools', f.tools, () => off('Desktop tools', 'None available')),
    vault(),
    flag('Writing', f.writing, () => off('Writing', UPDATE_NOTE)),
    webTasks()
  ]
}

/** The line under "Let Off Grid AI tasks use this browser". `canUseHere`: the row offers "Use this
 *  browser", the same change as Settings > Tasks > Web Use > Browser. */
export function browserTasksHint(s: {
  granted: boolean
  desktopWants: boolean
  canUseHere?: boolean
}): string {
  if (!s.granted) {
    return 'Off Grid AI Desktop can run web tasks here, signed in as you, in a tab it opens. Needs access to all sites, as page reading does.'
  }
  if (s.desktopWants) {
    return 'On. Web tasks from Off Grid AI Desktop run in a tab of their own here. Your other tabs are never touched.'
  }
  return s.canUseHere
    ? 'Allowed. Off Grid AI Desktop runs web tasks in its own browser for now.'
    : 'Allowed. Turn on Tasks > Web Use > Default browser in Off Grid AI Desktop to use it.'
}

/** The panel's one-time ask, while the desktop wants web tasks here and access is not granted. */
export const BROWSER_TASKS_ASK =
  'Off Grid AI Desktop is waiting to run web tasks here, signed in as you. Allow access to all sites to start.'

/** Ask once: the desktop wants this browser, access is known to be missing, not asked before. */
export function shouldAskBrowserTasks(s: {
  desktopWants: boolean
  granted: boolean | null
  asked: boolean
}): boolean {
  return s.desktopWants && s.granted === false && !s.asked
}
