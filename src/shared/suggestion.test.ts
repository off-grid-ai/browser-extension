import { describe, expect, it } from 'vitest'
import { MAX_SUGGESTION_DISPLAY_CHARS, suggestionForDisplay } from './suggestion'

describe('suggestionForDisplay', () => {
  it.each([
    'Next: open the reviews.',
    'Next step: open the reviews',
    'Suggestion: compare prices!',
    'Try - sort by price.',
    'NONE',
    'none.',
    'None available',
    'x',
    '"Compare results"\nThen open reviews.',
    '<think>hmm</think>\n**Sort by price.**'
  ])('preserves Desktop text %j, with only outer whitespace removed', (text) => {
    expect(suggestionForDisplay(` \n${text}\t `)).toBe(text)
  })

  it.each(['', ' \n\t ', undefined, null, 7, {}, []])('ignores invalid text %j', (raw) => {
    expect(suggestionForDisplay(raw)).toBeNull()
  })

  it('preserves text at the display limit', () => {
    const text = 'x'.repeat(MAX_SUGGESTION_DISPLAY_CHARS)
    expect(suggestionForDisplay(` ${text} `)).toBe(text)
  })

  it('caps longer text and includes the ellipsis within the display limit', () => {
    const text = 'x'.repeat(MAX_SUGGESTION_DISPLAY_CHARS + 1)
    const displayed = suggestionForDisplay(text)
    expect(displayed).toBe(`${text.slice(0, MAX_SUGGESTION_DISPLAY_CHARS - 1)}…`)
    expect(displayed).toHaveLength(MAX_SUGGESTION_DISPLAY_CHARS)
  })
})
