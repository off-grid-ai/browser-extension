import { resolve } from 'path'
import { SIBLING_ALIASES, SIBLING_DEDUPE } from './vite.siblings'
import { defineConfig } from 'vite'

// The content script gets its OWN build, as a self-contained IIFE.
//
// This is not an optimization. `chrome.scripting.executeScript({ files })` injects a
// CLASSIC script — there is no module graph in that context. The main build code-splits and
// emits `content.js` starting with `import { ... } from './chunks/contracts.js'`, which is a
// syntax error the moment it is injected, so injection throws and page-text extraction fails
// 100% of the time. It typechecks and builds perfectly, which is what makes it nasty.
//
// The failure surfaced as "No permission for this tab" because the catch around
// executeScript could not tell a permission denial from a syntax error. Both are fixed:
// this config removes the cause, and tab-access.ts no longer blames permissions for
// everything.
//
// `inlineDynamicImports` + a single entry + `format: 'iife'` guarantees one file with no
// imports. Keep it that way: adding a second entry here silently reintroduces splitting.
// SCRIBE=1 builds Scribe's own bundle (src/content/scribe-entry.ts -> scribe.js) the same way: one
// self-contained IIFE, which the worker injects only into a frame where a text box got focus.
const scribe = process.env.SCRIBE === '1'

export default defineConfig({
  // Scribe's in-page UI is React (the ui-library components). A library build does not replace
  // process.env.NODE_ENV, and a page has no `process`: the production build is chosen here.
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  // The in-page UI's JSX compiles against @offgrid/i18n's runtime, like the popup and side panel.
  esbuild: { jsx: 'automatic', jsxImportSource: '@offgrid/i18n' },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@shared': resolve(__dirname, 'src/shared'),
      ...SIBLING_ALIASES
    },
    dedupe: SIBLING_DEDUPE
  },
  build: {
    outDir: 'dist/chrome',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, scribe ? 'src/content/scribe-entry.ts' : 'src/content/index.ts'),
      formats: ['iife'],
      name: scribe ? 'OffGridScribe' : 'OffGridContent',
      fileName: () => (scribe ? 'scribe.js' : 'content.js')
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        extend: true
      }
    }
  }
})
