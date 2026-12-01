import { resolve } from 'path'
import type { Plugin } from 'vite'

// Scribe's writing engine, `@offgrid/writing`, read from the sibling shared feature/scribe-notes
// worktree until its owner session pushes it. It is the built dist, so nothing here compiles
// another repo's source. When it is pushed, this becomes a package.json pin like operator-ui's
// (whose Scribe UI, `@offgrid/operator-ui/scribe`, already comes from the pin) and this file goes.
// tsconfig.json carries the same path for the type checker.

const root = resolve(__dirname, '..')

export const SIBLING_ALIASES = {
  '@offgrid/writing': resolve(root, 'shared/packages/writing/dist/index.js'),
  // The licence line and the Get / Open <app> action every Off Grid AI app draws. The `access`
  // entry carries only those two rules, not the feature list.
  '@offgrid/features/access': resolve(root, 'shared/packages/features/dist/access.mjs'),
  // Why something failed, as one plain line and one next step: the same table every app reads.
  '@offgrid/failures': resolve(root, 'shared/packages/failures/dist/index.mjs')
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

/**
 * The ui library's components are compiled against React's own JSX runtime, so their words would stay
 * English. Their JSX goes through @offgrid/i18n's runtime instead, like ours: text and readable props
 * show in the extension's language wherever the catalog has them (src/shared/i18n/library-keys.ts).
 */
export const libraryTextInAppLanguage = (): Plugin => ({
  name: 'offgrid-library-i18n',
  enforce: 'pre',
  resolveId(source, importer, options) {
    if (
      (source === 'react/jsx-runtime' || source === 'react/jsx-dev-runtime') &&
      importer?.includes('/@offgrid/operator-ui/')
    ) {
      return this.resolve(`@offgrid/i18n/${source.slice('react/'.length)}`, importer, {
        ...options,
        skipSelf: true
      })
    }
    return null
  }
})
