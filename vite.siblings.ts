import { resolve } from 'path'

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
