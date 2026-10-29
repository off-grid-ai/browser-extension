// Guard: the panel sets its own base text size. Chrome gives extension pages
// `body { font-size: 75% }`, Firefox does not; without this rule, text that inherits its size
// (the pairing status line on the Desktop tab) drew at 16px in Firefox and 12px in Chrome.

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

const THEME = readFileSync(resolve(__dirname, 'theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const PANEL = readFileSync(resolve(__dirname, '../sidepanel/index.css'), 'utf8')

describe('panel base text size', () => {
  it('sets the body to Chrome extension-page size, so Firefox matches', () => {
    expect(THEME).toMatch(/(^|\n)body\s*\{[^}]*font-size:\s*75%/)
  })

  it('leaves the root size alone, so rem stays 16px', () => {
    expect(THEME).not.toMatch(/(^|\n)html\s*\{[^}]*font-size/)
  })

  it('is loaded by the panel', () => {
    expect(PANEL).toContain("@import '../ui/theme.css'")
  })
})
