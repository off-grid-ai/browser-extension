// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
import { describe, expect, it } from 'vitest'
import {
  AMBIGUOUS,
  CHARSETS,
  DEFAULT_RANDOM,
  DEFAULT_SPEC,
  MAX_LENGTH,
  MIN_LENGTH,
  classAlphabet,
  generate,
  generatePassphrase,
  generatePronounceable,
  generateRandom
} from './generator'
import { MAX_REJECTIONS, pick, randomInt, shuffle, type RandomSource } from './random'
import { WORDLIST } from './wordlist'

/** Deterministic source: yields `values` in order, cycling. Counts draws. */
function seq(values: readonly number[]): RandomSource & { draws: number } {
  let i = 0
  const fn = ((buf: Uint32Array) => {
    buf[0] = values[i % values.length] ?? 0
    i += 1
    fn.draws = i
  }) as RandomSource & { draws: number }
  fn.draws = 0
  return fn
}

describe('randomInt (rejection sampler)', () => {
  it('reduces an accepted draw modulo n', () => {
    expect(randomInt(10, seq([123]))).toBe(3)
  })

  it('rejects draws in the biased tail and redraws', () => {
    // n=3: 2^32 % 3 === 1, so the single value 0xFFFFFFFF is the biased tail.
    const rng = seq([0xffffffff, 5])
    expect(randomInt(3, rng)).toBe(2)
    expect(rng.draws).toBe(2)
  })

  it('accepts the largest unbiased value', () => {
    const rng = seq([0xfffffffe])
    expect(randomInt(3, rng)).toBe(0xfffffffe % 3)
    expect(rng.draws).toBe(1)
  })

  it('n = 6 rejects everything at or above floor(2^32/6)*6', () => {
    const limit = Math.floor(2 ** 32 / 6) * 6
    const rng = seq([limit, limit + 1, limit - 1])
    expect(randomInt(6, rng)).toBe((limit - 1) % 6)
    expect(rng.draws).toBe(3)
  })

  it('throws rather than spin forever on a broken source', () => {
    const rng = seq([0xffffffff])
    expect(() => randomInt(3, rng)).toThrow(/random source/)
    expect(rng.draws).toBe(MAX_REJECTIONS)
  })

  it.each([0, -1, 1.5, 2 ** 32 + 1, Number.NaN])('rejects n = %s', (n) => {
    expect(() => randomInt(n, seq([0]))).toThrow(RangeError)
  })

  it('n = 1 is always 0', () => {
    expect(randomInt(1, seq([0xffffffff]))).toBe(0)
  })

  it('is roughly uniform with the real crypto source', () => {
    const counts = new Array(6).fill(0) as number[]
    const N = 60_000
    for (let i = 0; i < N; i += 1) {
      const k = randomInt(6)
      counts[k] = (counts[k] ?? 0) + 1
    }
    for (const c of counts) {
      expect(Math.abs(c - N / 6)).toBeLessThan(N / 6 / 10)
    }
  })
})

describe('pick and shuffle', () => {
  it('pick indexes by the sampled int', () => {
    expect(pick(['a', 'b', 'c'], seq([4]))).toBe('b')
  })
  it('pick throws on an empty list', () => {
    expect(() => pick([], seq([0]))).toThrow(RangeError)
  })
  it('shuffle is a permutation and does not mutate its input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8]
    const out = shuffle(input)
    expect([...out].sort()).toEqual(input)
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })
  it('shuffle with an all-zero source is a deterministic rotation', () => {
    expect(shuffle([1, 2, 3], seq([0]))).toEqual([2, 3, 1])
  })
})

describe('generateRandom', () => {
  it('defaults to 20 chars with every class present', () => {
    const pw = generateRandom()
    expect(pw).toHaveLength(20)
    expect(pw).toMatch(/[A-Z]/)
    expect(pw).toMatch(/[a-z]/)
    expect(pw).toMatch(/\d/)
    expect(pw).toMatch(/[^A-Za-z0-9]/)
  })

  it.each([MIN_LENGTH, 16, MAX_LENGTH])('honours length %i', (length) => {
    expect(generateRandom({ length })).toHaveLength(length)
  })

  it.each([MIN_LENGTH - 1, MAX_LENGTH + 1, 10.5])('rejects length %s', (length) => {
    expect(() => generateRandom({ length })).toThrow(RangeError)
  })

  it('requires at least one class', () => {
    expect(() =>
      generateRandom({ upper: false, lower: false, digits: false, symbols: false })
    ).toThrow(/character class/)
  })

  it('guarantees one of each chosen class even at minimum length (many trials)', () => {
    for (let i = 0; i < 300; i += 1) {
      const pw = generateRandom({ length: 4 })
      expect(pw).toMatch(/[A-Z]/)
      expect(pw).toMatch(/[a-z]/)
      expect(pw).toMatch(/\d/)
      expect(pw).toMatch(/[^A-Za-z0-9]/)
    }
  })

  it('uses only the chosen classes', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generateRandom({ upper: false, symbols: false, length: 30 })).toMatch(/^[a-z0-9]+$/)
      expect(generateRandom({ lower: false, digits: false, symbols: false })).toMatch(/^[A-Z]+$/)
    }
  })

  it('avoidAmbiguous never emits an ambiguous character', () => {
    for (let i = 0; i < 100; i += 1) {
      const pw = generateRandom({ length: 64, avoidAmbiguous: true })
      for (const c of AMBIGUOUS) {
        expect(pw).not.toContain(c)
      }
    }
  })

  it('classAlphabet only strips when asked', () => {
    expect(classAlphabet('digits', false)).toBe(CHARSETS.digits)
    expect(classAlphabet('digits', true)).toBe('23456789')
  })
})

describe('generatePronounceable', () => {
  it('always keeps a lowercase letter when both cases are on, however the draws fall', () => {
    // A source that always draws 0 capitalises every optional letter: the worst case, which
    // random draws reach about 0.6% of the time and which made this check flaky.
    const zeros: RandomSource = (buf) => buf.fill(0)
    for (const length of [MIN_LENGTH, 12]) {
      const value = generatePronounceable({ length }, zeros)
      expect(value).toMatch(/[a-z]/)
      expect(value).toMatch(/[A-Z]/)
    }
  })

  it('alternates consonants and vowels, letters only', () => {
    for (let i = 0; i < 50; i += 1) {
      const pw = generatePronounceable({ length: 14, upper: false }).toLowerCase()
      expect(pw).toMatch(/^[a-z]{14}$/)
      const isVowel = [...pw].map((c) => 'aeiou'.includes(c))
      for (let j = 1; j < isVowel.length; j += 1) {
        expect(isVowel[j]).not.toBe(isVowel[j - 1])
      }
    }
  })

  it('with upper and lower, contains both', () => {
    for (let i = 0; i < 100; i += 1) {
      const pw = generatePronounceable({ length: 8 })
      expect(pw).toMatch(/[A-Z]/)
      expect(pw).toMatch(/[a-z]/)
    }
  })

  it('upper only is all caps; lower only is all lowercase', () => {
    expect(generatePronounceable({ lower: false })).toMatch(/^[A-Z]{12}$/)
    expect(generatePronounceable({ upper: false })).toMatch(/^[a-z]{12}$/)
  })

  it('never uses l, so a capital never reads as I/l', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generatePronounceable({ length: 64 }).toLowerCase()).not.toContain('l')
    }
  })

  it('validates length and classes', () => {
    expect(() => generatePronounceable({ length: 3 })).toThrow(RangeError)
    expect(() => generatePronounceable({ upper: false, lower: false })).toThrow(RangeError)
  })
})

describe('generatePassphrase', () => {
  it('defaults to five list words joined by -', () => {
    const words = generatePassphrase().split('-')
    expect(words).toHaveLength(5)
    for (const w of words) {
      expect(WORDLIST).toContain(w)
    }
  })

  it('capitalize and includeNumber', () => {
    const p = generatePassphrase({
      words: 4,
      separator: ' ',
      capitalize: true,
      includeNumber: true
    })
    const words = p.split(' ')
    expect(words).toHaveLength(4)
    for (const w of words) {
      expect(w).toMatch(/^[A-Z][a-z]+\d?$/)
    }
    expect(p.match(/\d/g)).toHaveLength(1)
  })

  it.each([2, 21, 3.5])('rejects %s words', (words) => {
    expect(() => generatePassphrase({ words })).toThrow(RangeError)
  })
})

describe('generate dispatch', () => {
  it('routes each mode', () => {
    expect(
      generate({
        mode: 'random',
        length: 10,
        upper: false,
        lower: false,
        digits: true,
        symbols: false,
        avoidAmbiguous: false
      })
    ).toMatch(/^\d{10}$/)
    expect(generate({ mode: 'pronounceable', length: 6, upper: false, lower: true })).toMatch(
      /^[a-z]{6}$/
    )
    expect(
      generate({
        mode: 'passphrase',
        words: 3,
        separator: '.',
        capitalize: false,
        includeNumber: false
      }).split('.')
    ).toHaveLength(3)
  })
})

describe('WORDLIST', () => {
  it('has at least 1000 unique, short, lowercase words', () => {
    expect(WORDLIST.length).toBeGreaterThanOrEqual(1000)
    expect(new Set(WORDLIST).size).toBe(WORDLIST.length)
    for (const w of WORDLIST) {
      expect(w).toMatch(/^[a-z]{3,8}$/)
    }
  })
})

describe('DEFAULT_SPEC', () => {
  it('is a random password with the default options', () => {
    expect(DEFAULT_SPEC).toEqual({ mode: 'random', ...DEFAULT_RANDOM })
  })
})
