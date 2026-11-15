// Guard: the library Button's loading label ("Checking") is for screen readers only. The panel
// does not load the library's button sheet, so its own stylesheet must hide that label.

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8')

describe('a loading button label', () => {
  it('is hidden from view and kept for screen readers', () => {
    const rule = /\.og-visually-hidden\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toContain('position: absolute')
    expect(rule).toContain('clip: rect(0, 0, 0, 0)')
    expect(rule).not.toContain('display: none')
  })
})
