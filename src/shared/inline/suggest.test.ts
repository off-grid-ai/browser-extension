import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SUGGEST,
  parseSuggestPrefs,
  stepLength,
  SUGGEST_MAX,
  SUGGEST_MIN,
  suggestOptions,
  toggleOption
} from './suggest'

describe('the Customize choices', () => {
  it('step the length by four inside the range', () => {
    expect(stepLength(DEFAULT_SUGGEST, 1).length).toBe(24)
    expect(stepLength(DEFAULT_SUGGEST, -1).length).toBe(16)
    expect(stepLength({ ...DEFAULT_SUGGEST, length: SUGGEST_MIN }, -1).length).toBe(SUGGEST_MIN)
    expect(stepLength({ ...DEFAULT_SUGGEST, length: SUGGEST_MAX }, 1).length).toBe(SUGGEST_MAX)
  })

  it('toggle one class without touching the rest', () => {
    expect(toggleOption(DEFAULT_SUGGEST, 'symbols')).toEqual({ ...DEFAULT_SUGGEST, symbols: false })
    expect(toggleOption(toggleOption(DEFAULT_SUGGEST, 'upper'), 'upper')).toEqual(DEFAULT_SUGGEST)
  })

  it('map onto the generator with lowercase on and nothing ambiguous dropped', () => {
    expect(suggestOptions(DEFAULT_SUGGEST)).toEqual({
      length: 20,
      lower: true,
      upper: true,
      digits: true,
      symbols: true,
      avoidAmbiguous: false
    })
  })

  it('come back from storage, with damage falling back to the default', () => {
    expect(parseSuggestPrefs(undefined)).toEqual(DEFAULT_SUGGEST)
    expect(parseSuggestPrefs('x')).toEqual(DEFAULT_SUGGEST)
    expect(parseSuggestPrefs({ length: 1000, symbols: false, digits: 'no' })).toEqual({
      ...DEFAULT_SUGGEST,
      length: SUGGEST_MAX,
      symbols: false
    })
    expect(parseSuggestPrefs({ length: Number.NaN }).length).toBe(20)
    expect(parseSuggestPrefs({ length: 2 }).length).toBe(SUGGEST_MIN)
  })
})
