// Guard: a focused field shows its 1px emerald border only. No ring, no glow.

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

const motion = readFileSync(resolve(__dirname, 'motion.css'), 'utf8')

describe('focus ring', () => {
  it('turns the border emerald and casts no shadow', () => {
    const rule = /\.og-focus-ring:focus-within\s*\{([^}]*)\}/.exec(motion)?.[1] ?? ''
    expect(rule).toContain('border-color: rgb(var(--og-rgb-border-focus)')
    expect(rule).not.toContain('box-shadow')
  })
})
