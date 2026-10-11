import { describe, expect, it } from 'vitest'
import { fillRefusalText, importSummaryText, refusalText } from './copy'
import { DENIED_REASONS } from './types'

describe('refusalText', () => {
  it.each(DENIED_REASONS)('has useful copy for %s', (reason) => {
    const text = refusalText({ id: 'a', type: 'denied', reason }, 'Fallback')
    expect(text.trim()).not.toBe('')
    expect(text).not.toContain('Fallback')
    expect(text).not.toMatch(/[—!‘’“”]/)
  })

  it('points export to Desktop and explains the supported item fields', () => {
    expect(refusalText({ id: 'a', type: 'denied', reason: 'export_in_desktop' }, 'x')).toBe(
      'Export your vault from Off Grid AI Desktop. It saves an encrypted KDBX file.'
    )
    expect(refusalText({ id: 'a', type: 'denied', reason: 'unsupported_kind' }, 'x')).toBe(
      'Desktop saves logins with at most one website and secure notes. Remove folders, favorites, extra websites and TOTP secrets, then try again.'
    )
  })

  it('words a known refusal', () => {
    expect(refusalText({ id: 'a', type: 'denied', reason: 'unsupported_kind' }, 'x')).toMatch(
      /Desktop saves logins with at most one website and secure notes/
    )
    expect(refusalText({ id: 'a', type: 'denied', reason: 'origin_mismatch' }, 'x')).toBe(
      'That entry is not for this site, so it was not filled.'
    )
  })

  it('names an unknown reason after the fallback, and falls back for errors and silence', () => {
    expect(refusalText({ id: 'a', type: 'denied', reason: 'future_reason' }, 'Not saved.')).toBe(
      'Not saved. (future_reason)'
    )
    expect(refusalText({ id: 'a', type: 'error', message: 'boom' }, 'Not saved.')).toBe(
      'Not saved.'
    )
    expect(refusalText(null, 'Not saved.')).toBe('Not saved.')
  })
})

describe('fillRefusalText', () => {
  it('words every refusal the safety gate gives, and has a fallback', () => {
    for (const reason of [
      'no_matching_form',
      'insecure_page',
      'cross_origin_form_action',
      'cross_origin_frame',
      'field_covered',
      'field_disabled',
      'field_outside_viewport',
      'field_zero_size',
      'field_too_small',
      'field_display_none',
      'field_visibility_hidden',
      'field_transparent',
      'untrusted_event',
      'not_user_initiated',
      'already_filled',
      'no_fields'
    ]) {
      expect(fillRefusalText(reason)).not.toBe('Not filled.')
      expect(fillRefusalText(reason)).not.toContain('_')
    }
    expect(fillRefusalText('field_zero_size')).toBe(
      'Not filled: that field is not visible on this page.'
    )
    expect(fillRefusalText(undefined)).toBe('Not filled.')
    expect(fillRefusalText('something_new')).toBe('Not filled.')
  })
})

describe('importSummaryText', () => {
  const result = { id: 'i', type: 'imported', saved: 120, skipped: 1, failed: 0 } as const

  it.each([
    ['duplicate', '1 already in your vault'],
    ['missing_credentials', '1 had no username or password'],
    ['empty_row', '1 empty'],
    ['invalid_item', '1 not supported'],
    ['malformed_row', '1 could not be read']
  ] as const)('words %s without row details', (reason, text) => {
    const summary = importSummaryText({
      ...result,
      skippedRows: [{ row: 42, reason }],
      skipReasons: { [reason]: 1 }
    })
    expect(summary).toBe(`Imported 120 items. Skipped 1: ${text}.`)
    expect(summary).not.toMatch(/[—!‘’“”]/)
  })

  it.each([0, 1, 2])('shows only the imported count with no skips: %s', (saved) => {
    expect(importSummaryText({ ...result, saved, skipped: 0 })).toBe(
      `Imported ${saved} ${saved === 1 ? 'item' : 'items'}.`
    )
  })

  it('uses complete reason counts, omits zero reasons, and orders them consistently', () => {
    expect(
      importSummaryText({
        ...result,
        skipped: 3,
        skipReasons: {
          missing_credentials: 1,
          duplicate: 2,
          empty_row: 0
        }
      })
    ).toBe('Imported 120 items. Skipped 3: 2 already in your vault, 1 had no username or password.')
  })

  it('keeps counts from older Desktop responses and reports failures', () => {
    expect(importSummaryText({ ...result, saved: 1, failed: 2 })).toBe(
      'Imported 1 item. Skipped 1. Failed 2.'
    )
  })
})
