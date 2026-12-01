import { resolve } from 'path'
import { existsSync, readdirSync, readFileSync } from 'fs'
import type { Plugin } from 'vite'
import {
  libraryTextInAppLanguage,
  noBundledWordList,
  SIBLING_ALIASES,
  SIBLING_DEDUPE,
  WORD_LIST
} from './vite.siblings'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// One build, three entry points — the three MV3 contexts. The manifest is NOT produced
// here; it comes from scripts/build-manifest.mjs so both browser targets stay in sync
// from a single source of truth (see CLAUDE.md "Stack").
//
// Entry file names are pinned (`[name].js`, no hash) because the manifest references
// `background.js` and the worker injects `content.js` by literal path. A content-hashed
// filename would break both on every build.
/** Scribe's word list, next to background.js, for the worker's checker to load. */
const wordList = (): Plugin => ({
  name: 'offgrid-word-list',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'english-words.txt', source: readFileSync(WORD_LIST) })
  }
})

/** Each language's strings, next to background.js: the worker hands them to a page's content script. */
const CATALOGS = resolve(__dirname, 'node_modules/@offgrid/i18n/catalogs')
const catalogFiles = (): Plugin => ({
  name: 'offgrid-catalogs',
  generateBundle() {
    for (const code of readdirSync(CATALOGS)) {
      const file = resolve(CATALOGS, code, 'extension.json')
      if (existsSync(file)) {
        this.emitFile({ type: 'asset', fileName: `i18n/${code}.json`, source: readFileSync(file) })
      }
    }
  }
})

export default defineConfig(({ mode }) => ({
  // JSX compiles against @offgrid/i18n's runtime: text shows in the app language; English is unchanged.
  plugins: [
    react({ jsxImportSource: '@offgrid/i18n' }),
    tailwindcss(),
    wordList(),
    catalogFiles(),
    libraryTextInAppLanguage(),
    noBundledWordList()
  ],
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
    emptyOutDir: false, // the manifest is written here by a separate step
    // MV3 forbids remote code and inline script; keeping sourcemaps external in dev only.
    sourcemap: mode === 'development' ? 'inline' : false,
    minify: mode !== 'development',
    rollupOptions: {
      input: {
        background: resolve(__dirname, 'src/background/index.ts'),
        // NOTE: the content script is NOT built here. It needs a single-file IIFE with no
        // imports, which code-splitting cannot produce — see vite.content.config.ts.
        sidepanel: resolve(__dirname, 'src/sidepanel/index.html'),
        permissions: resolve(__dirname, 'src/permissions/index.html'),
        // The save offer card, framed inside a page (shared/inline/offer-card.ts).
        offer: resolve(__dirname, 'src/offer/index.html'),
        // The saved-logins picker with its search box, framed the same way (shared/inline/picker.ts).
        picker: resolve(__dirname, 'src/picker/index.html'),
        // Scribe's "Check writing on every site" button, framed in its card (src/scribe-access).
        scribeAccess: resolve(__dirname, 'src/scribe-access/index.html')
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name].js',
        assetFileNames: 'assets/[name][extname]'
      }
    }
  },
  publicDir: 'public'
}))
