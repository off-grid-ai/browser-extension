// Wire validation only. Password generation runs in Desktop.
import type { GeneratorSpec } from './generator-options'
type Fields = Record<string, unknown>
const flags = (s: Fields, keys: string[]) => keys.every((k) => typeof s[k] === 'boolean')
const integer = (v: unknown, min: number, max: number) =>
  Number.isInteger(v) && Number(v) >= min && Number(v) <= max
function passphrase(s: Fields): GeneratorSpec | null {
  if (
    !integer(s.words, 3, 20) ||
    typeof s.separator !== 'string' ||
    s.separator.length > 8 ||
    !flags(s, ['capitalize', 'includeNumber'])
  ) {
    return null
  }
  return {
    mode: 'passphrase',
    words: Number(s.words),
    separator: s.separator,
    capitalize: s.capitalize as boolean,
    includeNumber: s.includeNumber as boolean
  }
}
function characters(s: Fields): GeneratorSpec | null {
  if (!integer(s.length, 4, 128) || !flags(s, ['upper', 'lower'])) {
    return null
  }
  const base = { length: Number(s.length), upper: s.upper as boolean, lower: s.lower as boolean }
  if (s.mode === 'pronounceable') {
    return base.upper || base.lower ? { mode: s.mode, ...base } : null
  }
  if (s.mode !== 'random' || !flags(s, ['digits', 'symbols', 'avoidAmbiguous'])) {
    return null
  }
  if (![s.upper, s.lower, s.digits, s.symbols].includes(true)) {
    return null
  }
  return {
    mode: s.mode,
    ...base,
    digits: s.digits as boolean,
    symbols: s.symbols as boolean,
    avoidAmbiguous: s.avoidAmbiguous as boolean
  }
}
export function parseGeneratorSpec(raw: unknown): GeneratorSpec | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const s = raw as Fields
  return s.mode === 'passphrase' ? passphrase(s) : characters(s)
}
