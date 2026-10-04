// What the vault screen shows, from the desktop's answer to `status`. One place decides, so
// the panel and any other surface read Free/Pro and "desktop not running" the same way.

import type { VaultResponse, VaultState } from './types'

export type VaultGate = VaultState | 'pro_required' | 'desktop_unavailable' | 'unreachable'

export function vaultGate(res: VaultResponse | null): VaultGate {
  if (res?.type === 'status') {
    return res.state
  }
  if (res?.type === 'denied' && (res.reason === 'pro_required' || res.reason === 'not_paired')) {
    return res.reason
  }
  if (res?.type === 'denied' && res.reason === 'desktop_unavailable') {
    return 'desktop_unavailable'
  }
  return 'unreachable'
}
