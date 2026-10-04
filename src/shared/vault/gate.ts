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
