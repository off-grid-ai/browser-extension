import { describe, expect, it } from 'vitest'
import { MAX_LENGTH, MAX_WORDS, MIN_LENGTH, MIN_WORDS, specFor } from './generator-options'
import { parseGeneratorSpec } from './generator-spec'

const flags = { upper: true, lower: true, digits: true, symbols: true, avoidAmbiguous: false }
const lengths = Array.from({ length: MAX_LENGTH - MIN_LENGTH + 1 }, (_, i) => MIN_LENGTH + i)

describe('specFor', () => {
  it('asks Desktop for a request it accepts at every slider position, in every mode', () => {
    for (const mode of ['random', 'pronounceable', 'passphrase'] as const) {
      for (const length of lengths) {
        expect(parseGeneratorSpec(specFor(mode, length, flags)), `${mode} ${length}`).not.toBeNull()
      }
    }
  })

  it("keeps a passphrase within Desktop's word range", () => {
    expect(specFor('passphrase', MAX_LENGTH, flags)).toMatchObject({ words: MAX_WORDS })
    expect(specFor('passphrase', MIN_LENGTH, flags)).toMatchObject({ words: MIN_WORDS })
    expect(specFor('passphrase', 35, flags)).toMatchObject({ words: 7 })
  })
})
