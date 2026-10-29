// Guard: UI colour comes from the --og-* tokens (src/ui/tokens.css), never a literal, so light
// and dark both work. The panel uses the Tailwind token classes (text-text-muted, bg-surface,
// bg-primary/10) or rgb(var(--og-rgb-*)); the in-page UI uses var(--og-*) from
// shared/inline/tokens.ts. Fails on a hex colour, a numeric rgb()/hsl(), or a raw Tailwind
// palette class (text-neutral-500, bg-emerald-950, bg-black/30).

import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join, relative, resolve } from 'path'

const SRC = resolve(__dirname, '..')

/** Files that may hold literal colours, and why. */
const ALLOWED = new Set([
  // The vendored source of truth itself.
  'ui/tokens.css',
  // The brand mark and the agent's arrow are images (SVG data URIs), where var() cannot reach;
  // both mirror the desktop app's art.
  'content/logo-mark.ts',
  'shared/agent/pointer.ts'
])

const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/
// Black at an alpha is shadow ink, the same in both themes: rgb(0 0 0 / .2), rgb(0_0_0/0.6).
const SHADOW_INK = /rgba?\(0[\s,_]+0[\s,_]+0\s*[/,_]/g
const NUMERIC_COLOUR = /\b(?:rgba?|hsla?|oklch|oklab)\(\s*\d/
const PALETTE =
  /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|shadow|divide|placeholder|accent|caret|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d{2,3})?\b/

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) {
      return sources(path)
    }
    return /\.(?:tsx?|css)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : []
  })
}

/** Drop comments: a hex in prose (an issue number, a token note) is not a colour. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function rawColours(text: string): string[] {
  return code(text)
    .split('\n')
    .filter((line) => {
      const rest = line.replace(SHADOW_INK, '')
      return HEX.test(rest) || NUMERIC_COLOUR.test(rest) || PALETTE.test(rest)
    })
    .map((line) => line.trim())
}

describe('no raw colour in UI source', () => {
  it('finds none outside the token file and the two images', () => {
    const found = sources(SRC)
      .map((path) => ({ file: relative(SRC, path), lines: rawColours(readFileSync(path, 'utf8')) }))
      .filter((f) => !ALLOWED.has(f.file) && f.lines.length)
    expect(found).toEqual([])
  })

  it('catches each kind it is meant to catch', () => {
    for (const bad of [
      'color: #555;',
      "className='text-neutral-500'",
      'bg-emerald-950',
      'bg-black/30',
      'border: 1px solid rgba(255,255,255,.1);',
      'background: hsl(160 84% 39%);'
    ]) {
      expect(rawColours(bad)).toEqual([bad])
    }
  })

  it('lets the tokens and shadow ink through', () => {
    for (const ok of [
      'color: var(--og-text-secondary);',
      'background: rgb(var(--og-rgb-primary) / .1);',
      'shadow-[0_8px_24px_-16px_rgb(0_0_0/0.6)]',
      'box-shadow: 0 12px 32px rgb(0 0 0 / .18);',
      'bg-primary/10 text-text-muted border-border-light',
      '// microsoft/playwright#43658',
      '/* (#0a0a0a) */'
    ]) {
      expect(rawColours(ok)).toEqual([])
    }
  })
})
