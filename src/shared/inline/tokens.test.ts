import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { INLINE_CSS } from '../../content/inline-view'
import { SUGGEST_CSS } from '../../content/inline-suggest-view'
import { INLINE_SHADOW, INLINE_TOKENS, INLINE_TOKEN_SCOPE, inlineTokenCss } from './tokens'

const source = readFileSync(resolve(__dirname, '../../ui/tokens.css'), 'utf8')

describe('inline tokens', () => {
  it('scopes the light tokens to the root and the shadow layer by default', () => {
    const light = INLINE_TOKENS.split('@media')[0] ?? ''
    expect(light.startsWith(`${INLINE_TOKEN_SCOPE} {`)).toBe(true)
    // Values come from tokens.css itself, not a copy: light primary, light background.
    expect(light).toContain(
      /\[data-theme='light'\][^}]*?(--og-primary: #[0-9a-f]+;)/.exec(source)![1]
    )
    expect(light).toContain('--og-rgb-background: 255 255 255;')
  })

  it('gives the dark tokens under prefers-color-scheme: dark', () => {
    const dark = INLINE_TOKENS.split('@media (prefers-color-scheme: dark)')[1]
    expect(dark).toContain('--og-background: #0a0a0a;')
    expect(dark).toContain('--og-rgb-text: 255 255 255;')
  })

  it('carries every light colour token of the source in both themes', () => {
    const light = /\[data-theme='light'\],\s*\.light\s*\{([^}]*)\}/.exec(source)?.[1] ?? ''
    const names = light.match(/--og-[\w-]+(?=\s*:)/g)!
    expect(names.length).toBeGreaterThan(20)
    for (const name of names) {
      expect(INLINE_TOKENS.split(`${name}:`).length).toBe(3)
    }
  })

  it('carries the space and type scale once, outside the theme switch', () => {
    const shared = /\n:root\s*\{([^}]*)\}/.exec(source)?.[1] ?? ''
    const sizes = shared.match(/--og-(?:space|type)-[\w-]+\s*:\s*[^;]+;/g)!
    expect(sizes.length).toBeGreaterThan(10)
    const light = INLINE_TOKENS.split('@media')[0] ?? ''
    for (const size of sizes) {
      expect(light).toContain(size)
      expect(INLINE_TOKENS.split(size).length).toBe(2)
    }
  })

  it('defines the one in-page shadow once, outside the theme switch', () => {
    const light = INLINE_TOKENS.split('@media')[0] ?? ''
    expect(light).toContain(INLINE_SHADOW)
    expect(INLINE_TOKENS.split('--og-shadow-sm:').length).toBe(2)
  })

  it('casts no glow, halo or deep shadow on the page: every box-shadow is the token', () => {
    const shadows = `${INLINE_CSS}${SUGGEST_CSS}`.match(/box-shadow\s*:[^;]+;/g)!
    expect(shadows.length).toBeGreaterThan(0)
    for (const shadow of shadows) {
      expect(shadow).toBe('box-shadow: var(--og-shadow-sm);')
    }
  })

  it('takes another scope', () => {
    expect(inlineTokenCss(source, ':host').startsWith(':host {')).toBe(true)
  })

  it('fails loudly when the vendored file changes shape', () => {
    expect(() => inlineTokenCss(':root { --og-primary: #000; }')).toThrow(/light/)
    expect(() => inlineTokenCss("[data-theme='light'], .light { --og-x: 1; }")).toThrow(/dark/)
    expect(() =>
      inlineTokenCss(
        "[data-theme='light'], .light { --og-x: 1; } :root, [data-theme='dark'], .dark { --og-x: 2; }"
      )
    ).toThrow(/theme-independent/)
  })
})
