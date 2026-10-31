// Guard: the in-page mark and the Scribe card's BrandMark (ui-library) are one trace. Until
// ui-library exports the path, a drift on either side fails here.

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { createRequire } from 'module'
import { dirname, join } from 'path'
import { LOGO_PATH, LOGO_TRANSFORM, LOGO_VIEWBOX } from './logo-mark'

const scribe = dirname(createRequire(import.meta.url).resolve('@offgrid/operator-ui/scribe'))
const brandMark = readFileSync(join(scribe, 'BrandMark.js'), 'utf8')

describe('the Off Grid AI mark', () => {
  it("is the same trace as the Scribe card's BrandMark", () => {
    expect(brandMark).toContain(`"${LOGO_PATH}"`)
    expect(brandMark).toContain(`"${LOGO_VIEWBOX}"`)
    expect(brandMark).toContain(`"${LOGO_TRANSFORM}"`)
  })
})
