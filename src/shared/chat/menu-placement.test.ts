import { describe, expect, it } from 'vitest'
import { menuPlacement } from './menu-placement'

describe('menuPlacement', () => {
  it('opens down when the menu fits below the button', () => {
    expect(menuPlacement({ spaceBelow: 400, items: 3, alignEnd: false })).toBe('below')
  })

  it('opens up on the last message, where below is the composer', () => {
    // Reported: the last answer's menu showed only "Copy", cut off at the composer.
    expect(menuPlacement({ spaceBelow: 40, items: 3, alignEnd: false })).toBe('up')
  })

  it("anchors to the right edge for the user's own messages", () => {
    expect(menuPlacement({ spaceBelow: 400, items: 3, alignEnd: true })).toBe('belowEnd')
    expect(menuPlacement({ spaceBelow: 40, items: 3, alignEnd: true })).toBe('upEnd')
  })

  it('needs room for every row, not just the first', () => {
    expect(menuPlacement({ spaceBelow: 100, items: 3, alignEnd: false })).toBe('up')
    expect(menuPlacement({ spaceBelow: 120, items: 3, alignEnd: false })).toBe('below')
  })
})
