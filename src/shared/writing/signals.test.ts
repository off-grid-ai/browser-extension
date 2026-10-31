import { describe, expect, it } from 'vitest'
import { parseSignals, soWhatItem, wallItem } from './signals'

const TEXT =
  'We built a platform. Our team, our process and our values make us the best partner for you.'

describe('parseSignals', () => {
  it('reads the you:we meter, walls of text and "So what?" claims within the text', () => {
    const s = parseSignals(
      {
        youWe: { you: 1, we: 4, ratio: 0.25, target: 2, meetsTarget: false },
        wallOfText: [
          {
            span: [21, TEXT.length],
            reason: 'inline-list',
            words: 17,
            items: 3,
            suggest: 'structure'
          },
          { span: [0, 999], reason: 'long-paragraph', words: 120 }
        ],
        soWhat: [
          {
            span: [0, 20],
            claim: 'We built a platform.',
            why: 'It does not say what the reader gets.',
            rewrite: 'You get one place to run billing.',
            paragraphSpan: [0, TEXT.length]
          },
          { span: [0, 5], claim: 'We', why: 7 }
        ]
      },
      TEXT.length
    )
    expect(s.youWe).toEqual({ you: 1, we: 4, target: 2 })
    expect(s.wallOfText).toEqual([
      { start: 21, end: TEXT.length, reason: 'inline-list', words: 17, items: 3 }
    ])
    expect(s.soWhat).toEqual([
      {
        start: 0,
        end: 20,
        claim: 'We built a platform.',
        why: 'It does not say what the reader gets.',
        rewrite: 'You get one place to run billing.',
        paragraph: { start: 0, end: TEXT.length }
      }
    ])
  })

  it('is empty for an older desktop that sends no signals', () => {
    expect(parseSignals(undefined, 10)).toEqual({ youWe: null, wallOfText: [], soWhat: [] })
  })
})

describe('the review panel items', () => {
  it('names a wall of text in one line, with the start of the passage', () => {
    expect(
      wallItem(TEXT, { start: 21, end: TEXT.length, reason: 'inline-list', words: 17, items: 3 }, 0)
    ).toEqual({
      id: 'wall:0:21',
      excerpt: 'Our team, our process and our values make us the best…',
      why: 'Inline list of 3 items'
    })
    expect(wallItem(TEXT, { start: 0, end: 20, reason: 'long-paragraph', words: 120 }, 1).why).toBe(
      'Long paragraph, 120 words'
    )
  })

  it('offers a "So what?" rewrite only when there is one', () => {
    const base = { start: 0, end: 3, claim: 'c', why: 'w', paragraph: { start: 0, end: 3 } }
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
})
