// Guard: one Off Grid AI mark. The in-page mark is the ui-library's OFFGRID_MARK, the one the
// Scribe card's BrandMark draws, and its module stays data only so content scripts stay small.

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { createRequire } from 'module'
import { OFFGRID_MARK } from '@offgrid/operator-ui/scribe/mark'
import { LOGO_PATH, LOGO_TAB_ICON, LOGO_TRANSFORM, LOGO_VIEWBOX } from './logo-mark'

describe('the Off Grid AI mark', () => {
  it("is the ui-library's mark, not a copy", () => {
    expect([LOGO_VIEWBOX, LOGO_TRANSFORM, LOGO_PATH]).toEqual([
      OFFGRID_MARK.viewBox,
      OFFGRID_MARK.transform,
      OFFGRID_MARK.path
    ])
    expect(decodeURIComponent(LOGO_TAB_ICON)).toContain(OFFGRID_MARK.path)
  })

  it('comes from a module with no imports, so no React reaches a content script', () => {
    const mark = readFileSync(
      createRequire(import.meta.url).resolve('@offgrid/operator-ui/scribe/mark'),
      'utf8'
    )
    expect(mark).not.toMatch(/^\s*import\b/m)
  })
})
