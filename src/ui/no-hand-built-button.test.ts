// Guard: every React button in src is the library's - Button (sidepanel/Button.tsx) or
// IconButton (sidepanel/IconButton.tsx), both from @offgrid/operator-ui. A plain <button> in
// JSX skips the shared behaviour (type, disabled guard, aria-busy) and, for an icon, the
// required label and tooltip.
//
// Not covered here, and why:
// - permissions/index.html is a plain HTML page with no React; a React component cannot render
//   in it without turning the page into an app.
// - The content script (content/*.ts) builds its shadow-root DOM by hand on purpose: it must not
//   load React or the panel's component library into a page it does not own.
// - motion.button (framer motion) is tracked separately; it is not a plain <button>.

import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { join, relative, resolve } from 'path'

const SRC = resolve(__dirname, '..')
const PLAIN_BUTTON = /<button[\s>]/

function components(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) {
      return components(path)
    }
    return e.name.endsWith('.tsx') && !e.name.endsWith('.test.tsx') ? [path] : []
  })
}

describe('no hand-built buttons', () => {
  it('finds the components it checks', () => {
    expect(components(SRC).length).toBeGreaterThan(20)
  })

  it('every <button> in a component is the library Button or IconButton', () => {
    const offenders = components(SRC)
      .filter((file) => PLAIN_BUTTON.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file))
    expect(offenders).toEqual([])
  })
})
