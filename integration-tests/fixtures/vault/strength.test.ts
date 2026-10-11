// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
import { describe, expect, it } from 'vitest'
import { generateRandom } from './generator'
import {
  SCORE_THRESHOLDS,
  STRENGTH_LABELS,
  effectiveLength,
  poolSize,
  scoreFor,
  strength
} from './strength'

describe('poolSize', () => {
  it.each([
    ['abc', 26],
    ['ABC', 26],
    ['123', 10],
    ['!!', 33],
    ['aA1!', 95],
    ['é', 100],
    ['', 0]
  ])('%s -> %i', (pw, size) => {
    expect(poolSize(pw)).toBe(size)
  })
})

describe('effectiveLength', () => {
  it('counts repeats once', () => {
    expect(effectiveLength('aaaaaa')).toBe(1)
  })
  it('counts ascending and descending runs as their first two characters', () => {
    expect(effectiveLength('abcdef')).toBe(2)
    expect(effectiveLength('987654')).toBe(2)
  })
  it('counts unrelated characters fully', () => {
    expect(effectiveLength('q8#Zm')).toBe(5)
  })
  it('a zigzag is not a run', () => {
    expect(effectiveLength('abab')).toBe(4)
  })
})

describe('scoreFor', () => {
  it('maps thresholds to scores 0-4', () => {
    expect(scoreFor(0)).toBe(0)
    expect(scoreFor((SCORE_THRESHOLDS[0] ?? 0) - 0.1)).toBe(0)
    expect(scoreFor(SCORE_THRESHOLDS[0] ?? 0)).toBe(1)
    expect(scoreFor(SCORE_THRESHOLDS[1] ?? 0)).toBe(2)
    expect(scoreFor(SCORE_THRESHOLDS[2] ?? 0)).toBe(3)
    expect(scoreFor(SCORE_THRESHOLDS[3] ?? 0)).toBe(4)
    expect(scoreFor(500)).toBe(4)
  })
})

describe('strength', () => {
  it('empty password is very weak with zero bits', () => {
    expect(strength('')).toEqual({ score: 0, label: STRENGTH_LABELS[0], entropyBits: 0 })
  })

  it.each(['password', 'Password', '123456', 'qwerty123', 'iloveyou'])(
    'common password %s scores 0',
    (pw) => {
      expect(strength(pw).score).toBe(0)
      expect(strength(pw).entropyBits).toBe(0)
    }
  )

  it('a repeated character string scores 0 despite length', () => {
    expect(strength('a'.repeat(40)).score).toBe(0)
  })

  it('a long keyboard run scores low', () => {
    expect(strength('abcdefghijklmnop').score).toBe(0)
  })

  it('a short lowercase word is weak', () => {
    expect(strength('sunset').score).toBeLessThanOrEqual(1)
  })

  it('a generated 20-character password is very strong', () => {
    const s = strength(generateRandom({ length: 20 }))
    expect(s.score).toBe(4)
    expect(s.label).toBe('Very strong')
    expect(s.entropyBits).toBeGreaterThan(100)
  })

  it('entropy is length x log2(pool), rounded to 0.1', () => {
    // 8 distinct lowercase, no runs: 8 * log2(26) = 37.6
    expect(strength('qzmxwkvj').entropyBits).toBe(37.6)
    expect(strength('qzmxwkvj').score).toBe(2)
  })

  it('labels line up with scores', () => {
    expect(STRENGTH_LABELS).toHaveLength(5)
    const s = strength('Tr0ub4dor&3xQ')
    expect(s.label).toBe(STRENGTH_LABELS[s.score])
  })
})
