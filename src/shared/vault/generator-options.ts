// UI defaults and the Desktop password-generation request shape. No generation runs here.

export const MIN_LENGTH = 4
export const MAX_LENGTH = 128
export const MIN_WORDS = 3
export const MAX_WORDS = 20

export interface RandomOptions {
  readonly length: number
  readonly upper: boolean
  readonly lower: boolean
  readonly digits: boolean
  readonly symbols: boolean
  readonly avoidAmbiguous: boolean
}

export interface PronounceableOptions {
  readonly length: number
  readonly upper: boolean
  readonly lower: boolean
}

export interface PassphraseOptions {
  readonly words: number
  readonly separator: string
  readonly capitalize: boolean
  readonly includeNumber: boolean
}

export type GeneratorSpec =
  | ({ readonly mode: 'random' } & RandomOptions)
  | ({ readonly mode: 'pronounceable' } & PronounceableOptions)
  | ({ readonly mode: 'passphrase' } & PassphraseOptions)

export const DEFAULT_RANDOM: RandomOptions = {
  length: 20,
  upper: true,
  lower: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: false
}

/** What the generator starts on: a random 20-character password. */
export const DEFAULT_SPEC: GeneratorSpec = { mode: 'random', ...DEFAULT_RANDOM }

export const DEFAULT_PASSPHRASE: PassphraseOptions = {
  words: 5,
  separator: '-',
  capitalize: false,
  includeNumber: false
}
