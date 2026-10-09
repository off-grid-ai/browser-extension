// The strong password the in-field menu suggests on a new-password field, 1Password-style,
// and the few choices "Customize" offers. Pure: the randomness is the vault generator's
// (crypto.getRandomValues with rejection sampling, so no modulo bias), injectable for tests.
//
// The suggestion lives only in the content script's memory and the field it is filled into.
// It is never logged, and leaves the page only through the sealed vault path when the person
// chooses Save.

import { generateRandom, type RandomOptions } from '../vault/generator'
import { cryptoRandom, type RandomSource } from '../vault/random'

/** Where the remembered choices live, in storage.local: never the password itself. */
export const SUGGEST_PREFS_KEY = 'offgrid.inline-suggest.v1'

export const SUGGEST_MIN = 8
export const SUGGEST_MAX = 64
export const SUGGEST_STEP = 4

export interface SuggestPrefs {
  readonly length: number
  readonly symbols: boolean
  readonly digits: boolean
  readonly upper: boolean
}

/** 20 characters with every class, as the generator defaults. */
export const DEFAULT_SUGGEST: SuggestPrefs = {
  length: 20,
  symbols: true,
  digits: true,
  upper: true
}

const clampLength = (n: number): number =>
  Math.min(SUGGEST_MAX, Math.max(SUGGEST_MIN, Math.round(n)))

/** Stored choices, with anything missing or damaged falling back to the default. */
export function parseSuggestPrefs(raw: unknown): SuggestPrefs {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const flag = (k: 'symbols' | 'digits' | 'upper') =>
    typeof r[k] === 'boolean' ? (r[k] as boolean) : DEFAULT_SUGGEST[k]
  return {
    length:
      typeof r.length === 'number' && Number.isFinite(r.length)
        ? clampLength(r.length)
        : DEFAULT_SUGGEST.length,
    symbols: flag('symbols'),
    digits: flag('digits'),
    upper: flag('upper')
  }
}

/** Lowercase is always on, so turning every option off still leaves a usable password. */
export function suggestOptions(p: SuggestPrefs): RandomOptions {
  return {
    length: clampLength(p.length),
    lower: true,
    upper: p.upper,
    digits: p.digits,
    symbols: p.symbols,
    avoidAmbiguous: false
  }
}

export function suggestPassword(p: SuggestPrefs, rng: RandomSource = cryptoRandom): string {
  return generateRandom(suggestOptions(p), rng)
}

/** One press of the length buttons: a step up or down, held inside the range. */
export function stepLength(p: SuggestPrefs, direction: 1 | -1): SuggestPrefs {
  return { ...p, length: clampLength(p.length + direction * SUGGEST_STEP) }
}

export function toggleOption(p: SuggestPrefs, key: 'symbols' | 'digits' | 'upper'): SuggestPrefs {
  return { ...p, [key]: !p[key] }
}
