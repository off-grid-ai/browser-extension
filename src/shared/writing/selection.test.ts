import { describe, expect, it } from 'vitest'
import { MAX_WRITING_CHARS } from './contracts'
import { selectionWorth } from './selection'

const TEXT = 'What we do:\nDiscovery: We run workshops to show what is possible.'

describe('selectionWorth', () => {
  it('takes a selection holding a word', () => {
    expect(selectionWorth(TEXT, [12, 21])).toEqual({ start: 12, end: 21 })
  })

  it('ignores no selection, an empty one, spaces or punctuation only, and an over-long one', () => {
    expect(selectionWorth(TEXT, null)).toBeNull()
    expect(selectionWorth(TEXT, [5, 5])).toBeNull()
    expect(selectionWorth('a  ,. b', [1, 5])).toBeNull()
    const long = 'word '.repeat(MAX_WRITING_CHARS)
    expect(selectionWorth(long, [0, MAX_WRITING_CHARS + 1])).toBeNull()
  })
})
