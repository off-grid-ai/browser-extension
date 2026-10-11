// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
// Password strength estimate: score 0-4, a label, and estimated entropy in bits.
//
// A deliberately small estimator (no 800 KB dictionary). Entropy is length times log2 of
// the character pool, where the length only counts characters that add information: a
// repeat of the previous character, or the next step of a run like "abc"/"321", counts as
// nothing. A known-common password scores 0 whatever its length.

import type { Strength, StrengthScore } from '../../../src/shared/vault/types'

export const STRENGTH_LABELS: readonly string[] = [
  'Very weak',
  'Weak',
  'Fair',
  'Strong',
  'Very strong'
]

/** Lower bounds (bits) for scores 1-4. */
export const SCORE_THRESHOLDS: readonly number[] = [28, 36, 60, 80]

/** The handful of passwords every breach list starts with. Matched case-insensitively. */
const COMMON = new Set([
  '123456',
  '12345678',
  '123456789',
  '1234567890',
  'password',
  'password1',
  'password123',
  'passw0rd',
  'qwerty',
  'qwerty123',
  'qwertyuiop',
  'abc123',
  '111111',
  '000000',
  'iloveyou',
  'admin',
  'admin123',
  'welcome',
  'welcome1',
  'letmein',
  'monkey',
  'dragon',
  'football',
  'baseball',
  'sunshine',
  'princess',
  'master',
  'login',
  'starwars',
  'trustno1',
  'superman',
  'whatever',
  'changeme',
  '1q2w3e4r',
  'zaq12wsx',
  'asdfghjkl'
])

const POOLS: readonly (readonly [RegExp, number])[] = [
  [/[a-z]/, 26],
  [/[A-Z]/, 26],
  [/\d/, 10],
  [/[\x20-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/, 33],
  [/[^\x20-\x7e]/, 100]
]

/** Size of the character pool the password draws from, by classes present. */
export function poolSize(password: string): number {
  return POOLS.reduce((sum, [re, size]) => (re.test(password) ? sum + size : sum), 0)
}

/** Characters that carry information: not a repeat, not the continuation of a +-1 run. */
export function effectiveLength(password: string): number {
  const codes = [...password].map((c) => c.codePointAt(0) ?? 0)
  let n = 0
  for (let i = 0; i < codes.length; i += 1) {
    const cur = codes[i] ?? 0
    const prev = codes[i - 1]
    const prev2 = codes[i - 2]
    const repeat = prev === cur
    const run =
      prev !== undefined &&
      prev2 !== undefined &&
      Math.abs(cur - prev) === 1 &&
      cur - prev === prev - prev2
    if (!repeat && !run) {
      n += 1
    }
  }
  return n
}

export function scoreFor(bits: number): StrengthScore {
  let score = 0
  for (const t of SCORE_THRESHOLDS) {
    if (bits >= t) {
      score += 1
    }
  }
  return score as StrengthScore
}

export function strength(password: string): Strength {
  const bits = COMMON.has(password.toLowerCase())
    ? 0
    : effectiveLength(password) * Math.log2(Math.max(poolSize(password), 1))
  const entropyBits = Math.round(bits * 10) / 10
  const score = scoreFor(entropyBits)
  return { score, label: STRENGTH_LABELS[score] ?? '', entropyBits }
}
