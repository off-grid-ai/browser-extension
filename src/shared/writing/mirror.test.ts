import { describe, expect, it } from 'vitest'
import { mirrorPieces } from './mirror'

describe('mirrorPieces', () => {
  it('cuts the text at each span, in order, with one mark per span', () => {
    const pieces = mirrorPieces('the teh plan is is good', [
      [4, 7],
      [13, 18]
    ])
    expect(pieces.filter((p) => p.mark).map((p) => p.text)).toEqual(['teh', 'is is'])
    expect(pieces.map((p) => p.text).join('')).toBe('the teh plan is is good ')
  })

  it('keeps a final empty line measurable with a trailing space', () => {
    expect(mirrorPieces('line\n', [])).toEqual([{ text: 'line\n ', mark: false }])
  })
})
