import { describe, expect, it } from 'vitest'
import { cleanSuggestion, MAX_SUGGESTION_CHARS, suggestionMessages } from './next-action'

describe('suggestionMessages', () => {
  it('asks for one next instruction from what happened and where the user is', () => {
    const [system, user] = suggestionMessages({
      asked: 'Search this store for boots',
      answer: 'The first result is Trail boots.',
      pageTitle: 'Results for boots'
    })
    expect(system?.content).toMatch(/one short instruction/)
    expect(user?.content).toContain('Search this store for boots')
    expect(user?.content).toContain('Results for boots')
  })

  it('leaves the page out when there is none', () => {
    expect(suggestionMessages({ asked: 'a', answer: 'b' })[1]?.content).not.toContain('on:')
  })
})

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
