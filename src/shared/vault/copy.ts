// What the user reads when the desktop's vault says no. One wording for every surface.

import { msg, translate } from '@offgrid/i18n'
import type { ImportResponse, ImportSkipReason, KnownDeniedReason, VaultResponse } from './types'

export const EXPORT_IN_DESKTOP_COPY = msg(
  'Export your vault from Off Grid AI Desktop. It saves an encrypted KDBX file.'
)

/** While Desktop's own window asks for the master password, and when the wait ends locked. */
export const UNLOCK_IN_DESKTOP_COPY = msg('Unlock the vault in the Off Grid AI Desktop window.')
export const STILL_LOCKED_COPY = msg('The vault is still locked.')
export const WAITING_FOR_DESKTOP_COPY = msg('Waiting for Off Grid AI Desktop')

const DENIED_COPY: Record<KnownDeniedReason, string> = {
  locked: msg('The vault is locked. Unlock it in Off Grid AI Desktop.'),
  not_paired: msg('Pair this browser with Off Grid AI Desktop first.'),
  origin_mismatch: msg('That entry is not for this site, so it was not filled.'),
  user_rejected: msg('Declined in Off Grid AI Desktop.'),
  not_found: msg('That entry no longer exists.'),
  // Desktop stores every item kind; it refuses only an item whose fields are not valid.
  unsupported_kind: msg(
    'Desktop could not save this item. Check that its required fields are filled in, then try again.'
  ),
  pro_required: msg('The vault is part of Off Grid AI Pro.'),
  desktop_unavailable: msg('Open Off Grid AI Desktop to use your vault.'),
  vault_unavailable: msg('Update Off Grid AI Desktop to use your vault here.'),
  unsupported_version: msg('Update this extension and Off Grid AI Desktop to use your vault.'),
  rate_limited: msg('Too many vault requests. Wait a moment and try again.'),
  export_in_desktop: EXPORT_IN_DESKTOP_COPY,
  invalid_card: msg('Check the card number and expiry date.')
}

/** A refusal or error, in words. `fallback` covers anything the desktop did not explain. */
export function refusalText(res: VaultResponse | null, fallback: string): string {
  if (res?.type === 'denied') {
    return Object.hasOwn(DENIED_COPY, res.reason)
      ? translate(DENIED_COPY[res.reason as KnownDeniedReason])
      : `${fallback} (${res.reason})`
  }
  return fallback
}

const NOT_VISIBLE = msg('Not filled: that field is not visible on this page.')

const FILL_REFUSAL: Record<string, string> = {
  no_matching_form: msg('No form on this page fits that entry.'),
  insecure_page: msg('Not filled: this page is not HTTPS.'),
  cross_origin_form_action: msg('Not filled: this form sends to a different site.'),
  cross_origin_frame: msg('Not filled: the form is in a frame from a different site.'),
  field_covered: msg('Not filled: something on the page is covering the field.'),
  field_disabled: msg('Not filled: that field is switched off on this page.'),
  field_outside_viewport: msg('Not filled: scroll the field into view and try again.'),
  field_zero_size: NOT_VISIBLE,
  field_too_small: NOT_VISIBLE,
  field_display_none: NOT_VISIBLE,
  field_visibility_hidden: NOT_VISIBLE,
  field_transparent: NOT_VISIBLE,
  untrusted_event: msg('Not filled: that click did not come from you.'),
  not_user_initiated: msg('Not filled: filling needs a click from you.'),
  already_filled: msg('Already filled once. Pick the entry again to fill it again.'),
  no_fields: msg('No form on this page fits that entry.'),
  wrong_site: msg('Not filled: the page changed to a different site. Pick the entry again.')
}

/** What to tell the person when the page refused a fill, for any reason the gate gives. */
export function fillRefusalText(reason: string | undefined): string {
  return translate((reason && FILL_REFUSAL[reason]) || msg('Not filled.'))
}

const IMPORT_SKIP_COPY: Record<ImportSkipReason, string> = {
  duplicate: 'already in your vault',
  missing_credentials: 'had no username or password',
  empty_row: 'empty',
  invalid_item: 'not supported',
  malformed_row: 'could not be read'
}

/** A compact import summary. Counts cover all skips, even when row details are limited. */
export function importSummaryText(result: ImportResponse): string {
  const imported = `Imported ${result.saved} ${result.saved === 1 ? 'item' : 'items'}.`
  const details = (Object.keys(IMPORT_SKIP_COPY) as ImportSkipReason[]).flatMap((reason) => {
    const count = result.skipReasons?.[reason] ?? 0
    return count > 0 ? [`${count} ${IMPORT_SKIP_COPY[reason]}`] : []
  })
  const skipped =
    result.skipped > 0
      ? ` Skipped ${result.skipped}${details.length > 0 ? `: ${details.join(', ')}` : ''}.`
      : ''
  const failed = result.failed > 0 ? ` Failed ${result.failed}.` : ''
  return `${imported}${skipped}${failed}`
}
