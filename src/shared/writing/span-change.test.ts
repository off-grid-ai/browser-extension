import { describe, expect, it } from 'vitest'
import { inSpan } from './span-change'

const SPAN = { start: 12, end: 40 }

describe('inSpan', () => {
  it('leaves a change on the whole box as it is', () => {
    const change = { kind: 'all', expect: 'a', text: 'b' } as const
    expect(inSpan(change, null)).toBe(change)
    expect(inSpan(change, undefined)).toBe(change)
  })

  it("moves a fix inside the selection to the selection's place in the box", () => {
    expect(inSpan({ kind: 'span', start: 2, end: 5, expect: 'teh', text: 'the' }, SPAN)).toEqual({
      kind: 'span',
      start: 14,
      end: 17,
      expect: 'teh',
      text: 'the'
    })
  })

  it('turns "all of it" into the selection, plain and formatted', () => {
    expect(inSpan({ kind: 'all', expect: 'old', text: 'new' }, SPAN)).toEqual({
      kind: 'span',
      start: 12,
      end: 40,
      expect: 'old',
      text: 'new'
    })
    expect(inSpan({ kind: 'formatted', expect: 'old', markdown: '- new' }, SPAN)).toEqual({
      kind: 'formatted',
      expect: 'old',
      markdown: '- new',
      start: 12,
      end: 40
    })
  })

  it('moves a formatted passage inside the selection', () => {
    expect(
      inSpan({ kind: 'formatted', expect: 'x', markdown: 'y', start: 1, end: 3 }, SPAN)
    ).toEqual({ kind: 'formatted', expect: 'x', markdown: 'y', start: 13, end: 15 })
  })
})
