import { describe, expect, it } from 'vitest'
import { refusalText } from './copy'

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
