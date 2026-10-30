import { resolve } from 'path'
import type { Plugin } from 'vite'

// Scribe's two packages, read from the sibling feature/scribe-notes worktrees until their owner
// sessions push them: `@offgrid/writing` (shared) and the Scribe UI of `@offgrid/operator-ui`
// (ui-library). Each is its built dist, so nothing here compiles another repo's source. When
// both are pushed, this becomes a package.json pin like operator-ui's and this file goes.
// tsconfig.json carries the same two paths for the type checker.

const root = resolve(__dirname, '..')

export const SIBLING_ALIASES = {
  '@offgrid/writing': resolve(root, 'shared/packages/writing/dist/index.js'),
  '@offgrid/operator-ui/scribe': resolve(root, 'ui-library/dist/hosts/scribe/index.js')
}

/** The sibling dists import these bare; one copy each, from this repo's node_modules. */
export const SIBLING_DEDUPE = ['react', 'react-dom', 'motion', '@phosphor-icons/react']

/**
 * The 82k-word list `@offgrid/writing` spells with. Shipped as a plain file the worker loads once
 * (src/background/scribe-check.ts). It is not web-accessible: pages cannot read it.
 */
export const WORD_LIST = resolve(root, 'shared/packages/writing/dist/english-words.txt')

/**
 * `@offgrid/writing` keeps a bundled copy of the word list behind a dynamic import, used only when
 * no source is set. The worker sets one (english-words.txt), so the copy would ship unused: it
 * resolves to an empty list instead.
 */
export const noBundledWordList = (): Plugin => ({
  name: 'offgrid-no-bundled-word-list',
  enforce: 'pre',
  resolveId(id) {
    return /dictionary-data(?:-[\w]+)?(?:\.js)?$/.test(id) ? '\0offgrid-empty-word-list' : null
  },
  load(id) {
    return id === '\0offgrid-empty-word-list'
      ? "export const WORDS = ''\nexport const WORD_COUNT = 0\n"
      : null
  }
})
