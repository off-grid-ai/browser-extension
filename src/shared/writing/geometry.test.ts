import { describe, expect, it } from 'vitest'
import { BADGE, anchorRight, badgeRect, cardRect, centreOf, clipRect, hits } from './geometry'

const field = { left: 100, top: 100, width: 400, height: 120 }

describe('clipRect', () => {
  it('keeps the part of a word inside the field', () => {
    expect(clipRect({ left: 90, top: 110, width: 30, height: 10 }, field)).toEqual({
      left: 100,
      top: 110,
      width: 20,
      height: 10
    })
    expect(clipRect({ left: 0, top: 0, width: 10, height: 10 }, field)).toBeNull()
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

  it('keeps the whole picker in the window when a tall box leaves no room above or below', () => {
    const r = cardRect({ left: 50, top: 60, width: 400, height: 500 }, size, {
      view,
      prefer: 'below'
    })
    expect(r.top).toBe(view.height - size.height - 6)
    expect(r.top + r.height).toBeLessThanOrEqual(view.height)
  })

  it('stays inside the viewport on the right', () => {
    expect(
      cardRect({ left: 700, top: 300, width: 30, height: 20 }, size, { view, prefer: 'above' }).left
    ).toBe(494)
  })
})

describe('anchorRight', () => {
  it("puts the element's right edge on the slot's right edge", () => {
    // The chip's 84px slot ends at 657 in a 900px viewport: a 24px icon draws at 633-657, at
    // the field's edge, not at the slot's left end over the text.
    expect(anchorRight({ left: 573, top: 370, width: 84, height: 24 }, 900)).toEqual({
      right: 243,
      top: 370
    })
  })
})

describe('centreOf', () => {
  it("is the word's centre in viewport px", () => {
    expect(centreOf({ left: 100, top: 40, width: 40, height: 18 })).toEqual({ x: 120, y: 49 })
  })
})
