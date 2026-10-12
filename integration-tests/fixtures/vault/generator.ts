// Synthetic Desktop fixture only. This does not validate the Desktop vault implementation.
// Password generator: LastPass-equivalent modes.
//
//   random         - chosen character classes, at least one of each, optional no-ambiguous
//   pronounceable  - letters only, consonant/vowel syllables ("easy to say")
//   passphrase     - words from the embedded list, separator, optional caps and digit
//
// All randomness goes through random.ts (rejection sampling, no modulo bias). Generated
// values are returned to the caller and never logged or retained here.

import { cryptoRandom, pick, randomInt, shuffle, type RandomSource } from './random'
import { WORDLIST } from './wordlist'
import {
  DEFAULT_RANDOM,
  DEFAULT_PASSPHRASE,
  MIN_LENGTH,
  MAX_LENGTH,
  MIN_WORDS,
  MAX_WORDS,
  type RandomOptions,
  type PronounceableOptions,
  type PassphraseOptions,
  type GeneratorSpec
} from '../../../src/shared/vault/generator-options'
export {
  DEFAULT_RANDOM,
  DEFAULT_SPEC,
  MIN_LENGTH,
  MAX_LENGTH
} from '../../../src/shared/vault/generator-options'

export const CHARSETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>/?~'
} as const

/** Characters easily misread for one another (I/l/1/|, O/0/o) or awkward to type. */
export const AMBIGUOUS = 'Il1|O0o{}[]()/;:,.<>~'

export type CharClass = keyof typeof CHARSETS
const CLASSES: readonly CharClass[] = ['upper', 'lower', 'digits', 'symbols']

function checkLength(length: number): void {
  if (!Number.isInteger(length) || length < MIN_LENGTH || length > MAX_LENGTH) {
    throw new RangeError(`length must be an integer from ${MIN_LENGTH} to ${MAX_LENGTH}`)
  }
}

/** The alphabet for one class, minus ambiguous characters when asked. */
export function classAlphabet(cls: CharClass, avoidAmbiguous: boolean): string {
  const all = CHARSETS[cls]
  return avoidAmbiguous ? [...all].filter((c) => !AMBIGUOUS.includes(c)).join('') : all
}

/**
 * Random mode. One character from each chosen class is guaranteed, the rest come from the
 * union, then the whole thing is shuffled so the guaranteed ones are not at the front.
 */
export function generateRandom(
  options: Partial<RandomOptions> = {},
  rng: RandomSource = cryptoRandom
): string {
  const o = { ...DEFAULT_RANDOM, ...options }
  checkLength(o.length)
  const alphabets = CLASSES.filter((c) => o[c]).map((c) => classAlphabet(c, o.avoidAmbiguous))
  if (alphabets.length === 0) {
    throw new RangeError('at least one character class must be enabled')
  }
  const union = [...alphabets.join('')]
  const chars = alphabets.map((a) => pick([...a], rng))
  while (chars.length < o.length) {
    chars.push(pick(union, rng))
  }
  return shuffle(chars, rng).join('')
}

// "l" is dropped from consonants so a capitalised syllable can never read as I/l.
const CONSONANTS = [...'bcdfghjkmnprstvwz']
const VOWELS = [...'aeiou']

/** Pronounceable mode: alternating consonant/vowel, letters only. */
export function generatePronounceable(
  options: Partial<PronounceableOptions> = {},
  rng: RandomSource = cryptoRandom
): string {
  const o = { length: 12, upper: true, lower: true, ...options }
  checkLength(o.length)
  if (!o.upper && !o.lower) {
    throw new RangeError('at least one of upper or lower must be enabled')
  }
  let consonant = randomInt(2, rng) === 0
  const chars: string[] = []
  for (let i = 0; i < o.length; i += 1) {
    chars.push(pick(consonant ? CONSONANTS : VOWELS, rng))
    consonant = !consonant
  }
  if (!o.lower) {
    return chars.join('').toUpperCase()
  }
  if (o.upper) {
    // Capitalise a random subset with one capital always present, and keep one other letter
    // lowercase, so both classes are present however the draws fall.
    const forced = randomInt(o.length, rng)
    const drawn = randomInt(o.length - 1, rng)
    const keptLower = drawn >= forced ? drawn + 1 : drawn
    return chars
      .map((c, i) =>
        i === forced || (i !== keptLower && randomInt(4, rng) === 0) ? c.toUpperCase() : c
      )
      .join('')
  }
  return chars.join('')
}

/** Passphrase mode: `words` entries from the embedded list. */
export function generatePassphrase(
  options: Partial<PassphraseOptions> = {},
  rng: RandomSource = cryptoRandom
): string {
  const o = { ...DEFAULT_PASSPHRASE, ...options }
  if (!Number.isInteger(o.words) || o.words < MIN_WORDS || o.words > MAX_WORDS) {
    throw new RangeError(`words must be an integer from ${MIN_WORDS} to ${MAX_WORDS}`)
  }
  const words: string[] = []
  for (let i = 0; i < o.words; i += 1) {
    const w = pick(WORDLIST, rng)
    words.push(o.capitalize ? w.charAt(0).toUpperCase() + w.slice(1) : w)
  }
  if (o.includeNumber) {
    const at = randomInt(words.length, rng)
    words[at] = `${words[at] ?? ''}${randomInt(10, rng)}`
  }
  return words.join(o.separator)
}

/** Synthetic Desktop fixture: generate from a tagged request. */
export function generate(spec: GeneratorSpec, rng: RandomSource = cryptoRandom): string {
  switch (spec.mode) {
    case 'pronounceable':
      return generatePronounceable(spec, rng)
    case 'passphrase':
      return generatePassphrase(spec, rng)
    default:
      return generateRandom(spec, rng)
  }
}
