import { describe, expect, it } from 'vitest'
import { cleanSuggestion, MAX_SUGGESTION_CHARS } from './next-action'

describe('cleanSuggestion', () => {
  it('keeps one plain instruction', () => {
    expect(cleanSuggestion('Add Trail boots to the cart.')).toBe('Add Trail boots to the cart')
    expect(cleanSuggestion('"Compare the first two results"\nbecause...')).toBe(
      'Compare the first two results'
    )
    expect(cleanSuggestion('Next step: open the reviews')).toBe('open the reviews')
    expect(cleanSuggestion('<think>hmm</think>\nSort by price')).toBe('Sort by price')
  })

  it('drops replies that are not a suggestion', () => {
    expect(cleanSuggestion('NONE')).toBeNull()
    expect(cleanSuggestion('none.')).toBeNull()
    expect(cleanSuggestion('')).toBeNull()
    expect(cleanSuggestion('ok')).toBeNull()
    expect(cleanSuggestion('x'.repeat(MAX_SUGGESTION_CHARS + 1))).toBeNull()
  })
})
