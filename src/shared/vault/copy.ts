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

const NOT_VISIBLE = 'Not filled: that field is not visible on this page.'

const FILL_REFUSAL: Record<string, string> = {
  no_matching_form: 'No form on this page fits that entry.',
  insecure_page: 'Not filled: this page is not HTTPS.',
  cross_origin_form_action: 'Not filled: this form sends to a different site.',
  cross_origin_frame: 'Not filled: the form is in a frame from a different site.',
  field_covered: 'Not filled: something on the page is covering the field.',
  field_disabled: 'Not filled: that field is switched off on this page.',
  field_outside_viewport: 'Not filled: scroll the field into view and try again.',
  field_zero_size: NOT_VISIBLE,
  field_too_small: NOT_VISIBLE,
  field_display_none: NOT_VISIBLE,
  field_visibility_hidden: NOT_VISIBLE,
  field_transparent: NOT_VISIBLE,
  untrusted_event: 'Not filled: that click did not come from you.',
  not_user_initiated: 'Not filled: filling needs a click from you.',
  already_filled: 'Already filled once. Pick the entry again to fill it again.',
  no_fields: 'No form on this page fits that entry.',
  wrong_site: 'Not filled: the page changed to a different site. Pick the entry again.'
}

/** What to tell the person when the page refused a fill, for any reason the gate gives. */
export function fillRefusalText(reason: string | undefined): string {
  return (reason && FILL_REFUSAL[reason]) || 'Not filled.'
}
