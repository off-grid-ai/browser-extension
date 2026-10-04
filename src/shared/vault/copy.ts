// What the user reads when the desktop's vault says no. One wording for every surface.

import type { VaultResponse } from './types'

const DENIED_COPY: Record<string, string> = {
  locked: 'The vault is locked. Unlock it in Off Grid AI Desktop.',
  not_paired: 'Pair this browser with Off Grid AI Desktop first.',
  origin_mismatch: 'That entry is not for this site, so it was not filled.',
  user_rejected: 'Declined in Off Grid AI Desktop.',
  not_found: 'That entry no longer exists.',
  unsupported_kind:
    'Your Off Grid AI Desktop vault keeps passwords and notes. Cards and addresses are not supported there yet.',
  pro_required: 'The vault is part of Off Grid AI Pro.',
  desktop_unavailable: 'Open Off Grid AI Desktop to use your vault.',
  vault_unavailable: 'Update Off Grid AI Desktop to use your vault here.'
}

/** A refusal or error, in words. `fallback` covers anything the desktop did not explain. */
export function refusalText(res: VaultResponse | null, fallback: string): string {
  if (res?.type === 'denied') {
    return DENIED_COPY[res.reason] ?? `${fallback} (${res.reason})`
  }
  return fallback
}
