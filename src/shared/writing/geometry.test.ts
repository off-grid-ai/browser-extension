import { describe, expect, it } from 'vitest'
import { BADGE, badgeRect, cardRect, clipRect, hits, underlineRect } from './geometry'

const field = { left: 100, top: 100, width: 400, height: 120 }

describe('clipRect and underlineRect', () => {
  it('keeps the part of a word inside the field', () => {
    expect(clipRect({ left: 90, top: 110, width: 30, height: 10 }, field)).toEqual({
      left: 100,
      top: 110,
      width: 20,
      height: 10
    })
    expect(clipRect({ left: 0, top: 0, width: 10, height: 10 }, field)).toBeNull()
  })

  it('draws a 2px line along the bottom of the word', () => {
    expect(underlineRect({ left: 120, top: 110, width: 40, height: 18 }, field)).toEqual({
      left: 120,
      top: 126,
      width: 40,
      height: 2
    })
  })

  it('draws nothing for an empty or scrolled-away word', () => {
    expect(underlineRect({ left: 120, top: 110, width: 0, height: 18 }, field)).toBeNull()
    expect(underlineRect({ left: 120, top: 400, width: 40, height: 18 }, field)).toBeNull()
  })
})

describe('badgeRect', () => {
  it('sits in the bottom-right corner of a tall field', () => {
    expect(badgeRect(field)).toEqual({ left: 472, top: 192, width: BADGE, height: BADGE })
  })

  it('centres on a one-line field and hides on a field too small for it', () => {
    expect(badgeRect({ left: 0, top: 0, width: 300, height: 30 })?.top).toBe(4)
    expect(badgeRect({ left: 0, top: 0, width: 40, height: 30 })).toBeNull()
    expect(badgeRect({ left: 0, top: 0, width: 300, height: 10 })).toBeNull()
  })
})

describe('hits', () => {
  it('counts a point on or just off a thin underline', () => {
    const rects = [{ left: 10, top: 10, width: 20, height: 2 }]
    expect(hits(rects, { x: 15, y: 11 })).toBe(true)
    expect(hits(rects, { x: 15, y: 13 })).toBe(true)
    expect(hits(rects, { x: 15, y: 20 })).toBe(false)
  })
})

describe('cardRect', () => {
  const view = { width: 800, height: 600 }
  const size = { width: 300, height: 150 }

  it('opens the issue card above the word when there is room, so the lines below stay visible', () => {
    expect(
      cardRect({ left: 50, top: 300, width: 30, height: 20 }, size, { view, prefer: 'above' })
    ).toEqual({
      left: 50,
      top: 144,
      width: 300,
      height: 150
    })
  })

  it('opens it below the word near the top of the window, where there is no room above', () => {
    expect(
      cardRect({ left: 50, top: 100, width: 30, height: 20 }, size, { view, prefer: 'above' }).top
    ).toBe(126)
  })

  it('hangs the inline picker under its paragraph, and above only when there is no room below', () => {
    expect(
      cardRect({ left: 50, top: 100, width: 30, height: 20 }, size, { view, prefer: 'below' }).top
    ).toBe(126)
    expect(
      cardRect({ left: 50, top: 500, width: 30, height: 20 }, size, { view, prefer: 'below' }).top
    ).toBe(344)
  })

  it('stays inside the viewport on the right', () => {
    expect(
      cardRect({ left: 700, top: 300, width: 30, height: 20 }, size, { view, prefer: 'above' }).left
    ).toBe(494)
  })
})
