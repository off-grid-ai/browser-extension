import { describe, expect, it } from 'vitest'
import {
  CHIP,
  chipRect,
  contextAround,
  MIN_WORDS,
  paragraphAt,
  sentenceCount,
  wordCount
} from './paragraph'

const TWO = 'We shipped the fix today. It is live for every account.'

describe('paragraphAt', () => {
  it('finds the line the caret sits in, without its outer spaces', () => {
    const text = `Hi Sam,\n  ${TWO}  \nThanks`
    const p = paragraphAt(text, text.indexOf('live'))
    expect(p).toEqual({ start: text.indexOf('We'), end: text.indexOf('account.') + 8, text: TWO })
    expect(text.slice(p!.start, p!.end)).toBe(TWO)
  })

  it('offers two or more sentences, or a long single one, and nothing shorter', () => {
    expect(paragraphAt(TWO, 3)).not.toBeNull()
    expect(paragraphAt('One short sentence here.', 3)).toBeNull()
    const long = `${Array.from({ length: MIN_WORDS }, () => 'word').join(' ')} and on`
    expect(paragraphAt(long, 0)?.text).toBe(long)
    expect(paragraphAt('Hi Sam,', 2)).toBeNull()
  })

  it('counts an unfinished sentence after a finished one', () => {
    expect(sentenceCount('First one. And a second')).toBe(2)
    expect(sentenceCount('Just one.')).toBe(1)
    expect(sentenceCount('   ')).toBe(0)
    expect(wordCount("don't over-think it")).toBe(3)
  })

  it('is null for a caret outside the text', () => {
    expect(paragraphAt(TWO, -1)).toBeNull()
    expect(paragraphAt(TWO, 999)).toBeNull()
  })
})

describe('contextAround', () => {
  it('sends the text on each side of the paragraph, marking where it was', () => {
    const text = `Before.\n${TWO}\nAfter.`
    expect(contextAround(text, paragraphAt(text, 10)!)).toBe('Before.\n[…]\nAfter.')
  })
})

describe('chipRect', () => {
  const field = { left: 0, top: 0, width: 500, height: 300 }

  it("sits inside the field's right edge, level with the paragraph's first line", () => {
    expect(chipRect([{ left: 10, top: 40, width: 300, height: 20 }], field, null)).toEqual({
      left: 500 - CHIP.width - 6,
      top: 38,
      width: CHIP.width,
      height: CHIP.height
    })
  })

  it('moves above the badge instead of covering it', () => {
    const badge = { left: 470, top: 270, width: 22, height: 22 }
    const at = chipRect([{ left: 10, top: 268, width: 300, height: 20 }], field, badge)
    expect(at!.top + CHIP.height).toBeLessThanOrEqual(badge.top)
  })

  it('shows no chip for a paragraph out of view or a narrow field', () => {
    expect(chipRect([{ left: 10, top: 400, width: 300, height: 20 }], field, null)).toBeNull()
    expect(chipRect([], field, null)).toBeNull()
    expect(
      chipRect([{ left: 0, top: 10, width: 50, height: 20 }], { ...field, width: 120 }, null)
    ).toBeNull()
  })
})
