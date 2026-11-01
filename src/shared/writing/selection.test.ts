import { describe, expect, it } from 'vitest'
import { MAX_WRITING_CHARS } from './contracts'
import { SELECTION_CHIP, selectionChipRect, selectionWorth } from './selection'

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

describe('selectionChipRect', () => {
  const view = { width: 900, height: 600 }
  const { width, height } = SELECTION_CHIP

  it("sits just past the last line's end, level with it", () => {
    const lines = [
      { left: 100, top: 100, width: 400, height: 20 },
      { left: 40, top: 120, width: 200, height: 20 }
    ]
    expect(selectionChipRect(lines, view)).toEqual({
      left: 246,
      top: 120 + (20 - height) / 2,
      width,
      height
    })
  })

  it('goes above the first line when the right edge has no room', () => {
    const lines = [{ left: 300, top: 200, width: 590, height: 20 }]
    expect(selectionChipRect(lines, view)).toEqual({
      left: 300,
      top: 200 - height - 6,
      width,
      height
    })
  })

  it('goes below the last line when there is no room above either', () => {
    const lines = [{ left: 300, top: 10, width: 590, height: 20 }]
    expect(selectionChipRect(lines, view)?.top).toBe(36)
  })

  it('stays inside the view and is null with nothing drawn', () => {
    const lines = [{ left: 10, top: 590, width: 50, height: 20 }]
    const r = selectionChipRect(lines, view)!
    expect(r.top + r.height).toBeLessThanOrEqual(view.height)
    expect(selectionChipRect([], view)).toBeNull()
  })
})
