// What the vault screen shows, from the desktop's answer to `status`. One place decides, so
// the panel and any other surface read Free/Pro and "desktop not running" the same way.

import { msg, t, translate } from '@offgrid/i18n'
import type { VaultResponse, VaultState } from './types'

const GATED = new Set(['desktop_unavailable', 'vault_unavailable'])

export type VaultGate =
  VaultState | 'pro_required' | 'vault_unavailable' | 'desktop_unavailable' | 'unreachable'

export function vaultGate(res: VaultResponse | null): VaultGate {
  if (res?.type === 'status') {
    return res.state
  }
  if (res?.type === 'denied' && (res.reason === 'pro_required' || res.reason === 'not_paired')) {
    return res.reason
  }
  if (res?.type === 'denied' && GATED.has(res.reason)) {
    return res.reason as VaultGate
  }
  return 'unreachable'
}

/** The one thing to do about a vault that is not open. */
export type GateStep = 'pair' | 'unlock' | 'open-desktop' | 'open-vault' | 'retry'

export interface GateNotice {
  /** Why the vault is not open, in one line. */
  readonly text: string
  readonly step: GateStep
}

const GATE_NOTICE: Record<Exclude<VaultGate, 'unlocked'>, GateNotice> = {
  locked: { text: msg('Your Off Grid AI vault is locked.'), step: 'unlock' },
  not_paired: {
    text: msg('Pair this browser with Off Grid AI Desktop to use your vault.'),
    step: 'pair'
  },
  not_initialized: {
    text: msg('Set up your vault in Off Grid AI Desktop. It then opens here.'),
    step: 'open-vault'
  },
  pro_required: { text: msg('The vault is part of Off Grid AI Pro.'), step: 'open-desktop' },
  desktop_unavailable: {
    text: msg('Off Grid AI Desktop is not running. Open it to use your vault.'),
    step: 'open-desktop'
  },
  vault_unavailable: {
    text: msg('Update Off Grid AI Desktop to use your vault here.'),
    step: 'open-desktop'
  },
  unreachable: { text: msg('Could not reach your Off Grid AI vault.'), step: 'retry' }
}

/** One wording and one next step for every surface: the panel and the in-field menu. */
export function gateNotice(gate: VaultGate): GateNotice | null {
  if (gate === 'unlocked') {
    return null
  }
  const notice = GATE_NOTICE[gate]
  return { text: translate(notice.text), step: notice.step }
}

/** The button for each step. Pairing is the panel's own card, so its label opens the panel. */
export const GATE_STEP_LABEL: Readonly<Record<GateStep, string>> = {
  get pair() {
    return t('Open Off Grid AI')
  },
  get unlock() {
    return t('Unlock')
  },
  get 'open-desktop'() {
    return t('Open Off Grid AI Desktop')
  },
  get 'open-vault'() {
    return t('Open Vault in Desktop')
  },
  get retry() {
    return t('Check again')
  }
}

/** Steps that ask Desktop to show its vault window; the surface then waits for it to open. */
export const waitsForDesktop = (step: GateStep): boolean =>
  step === 'unlock' || step === 'open-vault'
