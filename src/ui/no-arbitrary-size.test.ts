// Guard: UI sizes come from the Off Grid space and type scale (src/ui/tokens.css), never an
// invented number. The panel uses the Tailwind token classes (text-meta, text-label, text-h2,
// p-2, w-75: the spacing grid steps by --og-space-xs); the in-page UI uses var(--og-space-*)
// and var(--og-type-*-size) from shared/inline/tokens.ts. Fails on an arbitrary size class
// (text-[11px], w-[300px], backdrop-blur-[2px]), a React fontSize, or a literal px font size,
// padding, margin or gap in a stylesheet. Hairlines (borders, outlines), radii, shadows and the
// pixel geometry of icons are not spacing or type and stay literal.

import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join, relative, resolve } from 'path'

const SRC = resolve(__dirname, '..')

/** Files that may hold literal sizes, and why. */
const ALLOWED = new Set([
  // The vendored source of truth itself.
  'ui/tokens.css'
])

const ARBITRARY_CLASS = /\b[a-z][\w-]*-\[-?\d[\d.]*(?:px|rem|em)\]/
const ARBITRARY_TEXT = /\btext-\[\d/
const FONT_SIZE_PROP = /\bfontSize\s*:/
const CSS_FONT_PX = /\bfont(?:-size)?\s*:[^;{}]*\b\d[\d.]*px/
// A negative margin that centres a fixed-size dot on its point is geometry, not spacing.
const CSS_SPACE_PX =
  /\b(?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|inline|block))?\s*:[^;{}]*(?<![-\w.])[1-9][\d.]*px/

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) {
      return sources(path)
    }
    return /\.(?:tsx?|css)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : []
  })
}

/** Drop comments: a size in prose (a 400px panel) is not a style. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function rawSizes(text: string): string[] {
  return code(text)
    .split('\n')
    .filter((line) =>
      [ARBITRARY_CLASS, ARBITRARY_TEXT, FONT_SIZE_PROP, CSS_FONT_PX, CSS_SPACE_PX].some((re) =>
        re.test(line)
      )
    )
    .map((line) => line.trim())
}

describe('no arbitrary size in UI source', () => {
  it('finds none outside the token file', () => {
    const found = sources(SRC)
      .map((path) => ({ file: relative(SRC, path), lines: rawSizes(readFileSync(path, 'utf8')) }))
      .filter((f) => !ALLOWED.has(f.file) && f.lines.length)
    expect(found).toEqual([])
  })

  it('sizes the login picker icons and loading badge from tokens, not px', () => {
    const picker = resolve(SRC, 'picker')
    const boxPx = /\b(?:width|height)\s*:\s*\d[\d.]*px/
    const found = sources(picker).flatMap((path) =>
      code(readFileSync(path, 'utf8'))
        .split('\n')
        .filter((line) => boxPx.test(line))
        .map((line) => `${relative(SRC, path)}: ${line.trim()}`)
    )
    expect(found).toEqual([])
  })

  it('catches each kind it is meant to catch', () => {
    for (const bad of [
      'className="text-[11px] text-text-muted"',
      'className="max-h-[420px] w-[300px]"',
      'backdrop-blur-[2px]',
      'style={{ fontSize: 13 }}',
      'body { font: 13px/1.35 Menlo, monospace; }',
      '.note { font-size: 12px; }',
      '.row { gap: 10px; padding: 9px 12px; }',
      '.action { margin-top: 8px; }'
    ]) {
      expect(rawSizes(bad)).toEqual([bad])
    }
  })

  it('lets the tokens, hairlines and geometry through', () => {
    for (const ok of [
      'className="text-meta text-label p-2 w-75 max-w-80 h-19"',
      'body { font: var(--og-type-h3-size)/1.35 Menlo, monospace; }',
      '.row { gap: var(--og-space-sm); padding: var(--og-space-sm) var(--og-space-md); }',
      'border: 1px solid var(--og-border); outline-offset: -1px; border-radius: 6px;',
      '.marker { width: 14px; height: 14px; margin: -7px 0 0 -7px; }',
      'shadow-[0_0_20px_-6px_rgb(var(--og-rgb-primary)/0.9)]',
      'w-[85%] max-h-[60vh]',
      'padding: 0; margin: 0;',
      '// a capped box in a 400px panel',
      '/* font-size: 12px */'
    ]) {
      expect(rawSizes(ok)).toEqual([])
    }
  })
})
