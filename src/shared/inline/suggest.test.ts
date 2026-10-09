import { describe, expect, it } from 'vitest'
import { CHARSETS } from '../vault/generator'
import type { RandomSource } from '../vault/random'
import {
  DEFAULT_SUGGEST,
  parseSuggestPrefs,
  stepLength,
  SUGGEST_MAX,
  SUGGEST_MIN,
  suggestOptions,
  suggestPassword,
  toggleOption
} from './suggest'

const has = (pw: string, set: string) => [...pw].some((c) => set.includes(c))
const only = (pw: string, set: string) => [...pw].every((c) => set.includes(c))

describe('suggestPassword', () => {
  it('defaults to 20 characters with every class', () => {
    for (let i = 0; i < 50; i++) {
      const pw = suggestPassword(DEFAULT_SUGGEST)
      expect(pw).toHaveLength(20)
      for (const set of Object.values(CHARSETS)) {
        expect(has(pw, set)).toBe(true)
      }
    }
  })

  it('leaves out each class that is turned off, and always keeps lowercase', () => {
    const cases = [
      [{ symbols: false }, CHARSETS.symbols],
      [{ digits: false }, CHARSETS.digits],
      [{ upper: false }, CHARSETS.upper]
    ] as const
    for (const [off, missing] of cases) {
      for (let i = 0; i < 30; i++) {
        const pw = suggestPassword({ ...DEFAULT_SUGGEST, ...off })
        expect(has(pw, missing)).toBe(false)
        expect(has(pw, CHARSETS.lower)).toBe(true)
      }
    }
    const plain = suggestPassword({ length: 16, symbols: false, digits: false, upper: false })
    expect(only(plain, CHARSETS.lower)).toBe(true)
  })

  it('draws every character of its alphabet about equally often (no modulo bias)', () => {
    const alphabet = Object.values(CHARSETS).join('')
    const counts = new Map<string, number>()
    let total = 0
    for (let i = 0; i < 1500; i++) {
      for (const c of suggestPassword({ ...DEFAULT_SUGGEST, length: 64 })) {
        counts.set(c, (counts.get(c) ?? 0) + 1)
        total++
      }
    }
    expect(counts.size).toBe(alphabet.length)
    const mean = total / alphabet.length
    for (const c of alphabet) {
      // ~1100 draws per character: a biased draw shows far outside 20%.
      expect(Math.abs((counts.get(c) ?? 0) - mean) / mean).toBeLessThan(0.2)
    }
  })

  it('takes its randomness from the source it is given', () => {
    let calls = 0
    const counting: RandomSource = (buf) => {
      calls++
      crypto.getRandomValues(buf)
    }
    suggestPassword(DEFAULT_SUGGEST, counting)
    expect(calls).toBeGreaterThan(20)
  })
})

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
