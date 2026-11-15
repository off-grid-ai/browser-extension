import { describe, expect, it } from 'vitest'
import { soWhatItem, wallItem, youWeCount } from './signals'

const TEXT =
  'We built a platform. Our team, our process and our values make us the best partner for you.'

describe('the review panel items', () => {
  it('names a wall of text in one line, with the start of the passage', () => {
    const wall = {
      span: [21, TEXT.length] as [number, number],
      reason: 'inline-list' as const,
      words: 17,
      items: 3,
      suggest: 'structure' as const
    }
    expect(wallItem(TEXT, wall, 0)).toEqual({
      id: 'wall:0:21',
      excerpt: 'Our team, our process and our values make us the best…',
      why: 'Inline list of 3 items'
    })
    expect(
      wallItem(TEXT, { ...wall, span: [0, 20], reason: 'long-paragraph', words: 120 }, 1).why
    ).toBe('Long paragraph, 120 words')
  })

  it('offers a "So what?" rewrite only when there is one', () => {
    const base = {
      span: [0, 3] as [number, number],
      claim: 'c',
      why: 'w',
      paragraphSpan: [0, 3] as [number, number]
    }
    expect(soWhatItem({ ...base, rewrite: 'r' }, 0)).toEqual({
      id: 'sowhat:0:0',
      claim: 'c',
      why: 'w',
      rewrite: 'r'
    })
    expect(soWhatItem({ ...base, rewrite: null }, 1)).toEqual({
      id: 'sowhat:1:0',
      claim: 'c',
      why: 'w'
    })
  })

  it('draws the you:we meter from the ratio', () => {
    expect(youWeCount({ you: 1, we: 4, ratio: 0.25, target: 2, meetsTarget: false })).toEqual({
      you: 1,
      we: 4,
      target: 2
    })
  })
})
