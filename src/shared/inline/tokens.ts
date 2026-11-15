// The Off Grid colour tokens for the in-page UI: the in-field vault (a closed shadow root),
// the picker and offer frames, and the agent's working banner. They cannot load the panel's
// theme.css or skin, so they get the --og-* custom properties from the same vendored file,
// src/ui/tokens.css, read as text at build time. One source of truth, no second palette.
//
// The in-page UI follows the operating system (prefers-color-scheme), not the panel's
// data-theme switch: it sits on someone else's page and has no panel setting to read.
// Light is the default, as it was before tokens.

import TOKENS_CSS from '../../ui/tokens.css?raw'

/** Where the tokens apply: a frame page's root, or the layer inside a shadow root. */
export const INLINE_TOKEN_SCOPE = ':root, .layer'

const DARK_BLOCK = /:root,\s*\[data-theme='dark'\],\s*\.dark\s*\{([^}]*)\}/
const LIGHT_BLOCK = /\[data-theme='light'\],\s*\.light\s*\{([^}]*)\}/
/** The theme-independent block: font, radius, the space scale and the type scale. */
const SHARED_BLOCK = /(?:^|\n):root\s*\{([^}]*)\}/
const DECLARATION = /--og-[\w-]+\s*:\s*[^;]+;/g

/**
 * The one shadow the in-page UI may cast: a small lift, the same ink in both themes. No glows,
 * halos or deep drop shadows on someone else's page; a focused field shows its 1px border only.
 */
export const INLINE_SHADOW = '--og-shadow-sm: 0 1px 2px rgb(0 0 0 / .12);'

function declarations(css: string, block: RegExp, name: string): string {
  const found = block.exec(css)?.[1]?.match(DECLARATION)
  if (!found?.length) {
    throw new Error(`tokens.css: no ${name} tokens found`)
  }
  return found.join(' ')
}

/**
 * The light and dark token blocks of tokens.css, scoped for the in-page UI, with the
 * theme-independent space and type scale, so sizes read var(--og-space-sm) rather than a px.
 */
export function inlineTokenCss(css: string, scope = INLINE_TOKEN_SCOPE): string {
  const light = declarations(css, LIGHT_BLOCK, 'light')
  const dark = declarations(css, DARK_BLOCK, 'dark')
  const shared = declarations(css, SHARED_BLOCK, 'theme-independent')
  return `${scope} { ${shared} ${INLINE_SHADOW} ${light} }
@media (prefers-color-scheme: dark) { ${scope} { ${dark} } }
`
}

/** Prepend to every in-page stylesheet, before any rule that reads var(--og-*). */
export const INLINE_TOKENS = inlineTokenCss(TOKENS_CSS)
