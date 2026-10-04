import { describe, expect, it } from 'vitest'
import { fillRefusalText, refusalText } from './copy'

describe('refusalText', () => {
  it('words a known refusal', () => {
    expect(refusalText({ id: 'a', type: 'denied', reason: 'unsupported_kind' }, 'x')).toMatch(
      /Cards and addresses are not supported/
    )
    expect(refusalText({ id: 'a', type: 'denied', reason: 'origin_mismatch' }, 'x')).toBe(
      'That entry is not for this site, so it was not filled.'
    )
  })

  it('names an unknown reason after the fallback, and falls back for errors and silence', () => {
    expect(refusalText({ id: 'a', type: 'denied', reason: 'rate_limited' }, 'Not saved.')).toBe(
      'Not saved. (rate_limited)'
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
