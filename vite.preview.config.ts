// The translation preview's build: the side panel as a plain web page (src/preview/preview.html), with
// webextension-polyfill stood in for by src/preview/browser-stub.ts. `npm run build:preview` writes
// dist/preview/, which the translate editor serves under /apps/extension/.
import { resolve } from 'path'
import { cpSync } from 'fs'
import { defineConfig, mergeConfig, type Plugin, type UserConfig } from 'vite'
import base from './vite.config'

/** The shared app catalogs beside the page, for ?lang= without the editor. */
const catalogs = (): Plugin => ({
  name: 'offgrid-preview-catalogs',
  closeBundle() {
    cpSync(
      resolve(__dirname, 'node_modules/@offgrid/i18n/catalogs'),
      resolve(__dirname, 'dist/preview/catalogs'),
      {
        recursive: true,
        dereference: true
      }
    )
  }
})

export default defineConfig((env) => {
  const app = (typeof base === 'function' ? base(env) : base) as UserConfig
  const merged = mergeConfig(
    { ...app, build: { ...app.build, rollupOptions: undefined } },
    {
      root: resolve(__dirname, 'src/preview'),
      publicDir: resolve(__dirname, 'public'),
      base: './',
      plugins: [catalogs()],
      resolve: {
        alias: { 'webextension-polyfill': resolve(__dirname, 'src/preview/browser-stub.ts') }
      },
      build: {
        outDir: resolve(__dirname, 'dist/preview'),
        emptyOutDir: true,
        rollupOptions: { input: resolve(__dirname, 'src/preview/preview.html') }
      }
    }
  )
  return merged
})
