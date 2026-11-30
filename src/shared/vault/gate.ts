// What the vault screen shows, from the desktop's answer to `status`. One place decides, so
// the panel and any other surface read Free/Pro and "desktop not running" the same way.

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
  locked: { text: 'Your Off Grid AI vault is locked.', step: 'unlock' },
  not_paired: {
    text: 'Pair this browser with Off Grid AI Desktop to use your vault.',
    step: 'pair'
  },
  not_initialized: {
    text: 'Set up your vault in Off Grid AI Desktop. It then opens here.',
    step: 'open-vault'
  },
  pro_required: { text: 'The vault is part of Off Grid AI Pro.', step: 'open-desktop' },
  desktop_unavailable: {
    text: 'Off Grid AI Desktop is not running. Open it to use your vault.',
    step: 'open-desktop'
  },
  vault_unavailable: {
    text: 'Update Off Grid AI Desktop to use your vault here.',
    step: 'open-desktop'
  },
  unreachable: { text: 'Could not reach your Off Grid AI vault.', step: 'retry' }
}

/** One wording and one next step for every surface: the panel and the in-field menu. */
export function gateNotice(gate: VaultGate): GateNotice | null {
  return gate === 'unlocked' ? null : GATE_NOTICE[gate]
}

/** The button for each step. Pairing is the panel's own card, so its label opens the panel. */
export const GATE_STEP_LABEL: Record<GateStep, string> = {
  pair: 'Open Off Grid AI',
  unlock: 'Unlock',
  'open-desktop': 'Open Off Grid AI Desktop',
  'open-vault': 'Open Vault in Desktop',
  retry: 'Check again'
}

/** Steps that ask Desktop to show its vault window; the surface then waits for it to open. */
export const waitsForDesktop = (step: GateStep): boolean =>
  step === 'unlock' || step === 'open-vault'
