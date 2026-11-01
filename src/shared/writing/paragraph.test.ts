import { describe, expect, it } from 'vitest'
import { CHIP, chipRect } from './paragraph'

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
