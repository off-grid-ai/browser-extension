import { resolve } from 'path'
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
export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@shared': resolve(__dirname, 'src/shared')
    }
  },
  build: {
    outDir: 'dist/chrome',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/content/index.ts'),
      formats: ['iife'],
      name: 'OffGridContent',
      fileName: () => 'content.js'
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        extend: true
      }
    }
  }
})
