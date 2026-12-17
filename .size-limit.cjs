// Size budgets for every entry point of the built Chrome extension (dist/chrome).
//
// Each entry is the file the browser loads plus every chunk it imports statically and, for an
// extension page, the stylesheets its HTML links: the bytes that have to be read and parsed
// before that context runs. Lazy `import()` chunks are left out. Sizes are gzipped.
//
// The limits are the size at the commit named in perf/README.md plus about 10%. A change that
// grows an entry past its limit fails `npm run size` and CI. To move a budget on purpose, see
// perf/README.md.
//
// Needs a build first: `npm run size` builds, `npm run size:check` reads an existing dist/chrome.
// SIZE_LIMIT_DIST points it at another build folder.

/* global __dirname, process */

const { existsSync, readFileSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')

const DIST = resolve(__dirname, process.env.SIZE_LIMIT_DIST || 'dist/chrome')

const STATIC_IMPORT = /(?:from|import)\s*["'](\.{1,2}\/[^"']+\.js)["']/g
const HTML_ASSET = /<(?:script|link)\b[^>]*\b(?:src|href)="\/([^"]+\.(?:js|css))"/g

/** The file and every chunk it imports statically, followed through the chunks they import. */
function withStaticImports(file, seen = new Set()) {
  if (seen.has(file)) {
    return seen
  }
  seen.add(file)
  if (!file.endsWith('.js') || !existsSync(file)) {
    return seen
  }
  for (const match of readFileSync(file, 'utf8').matchAll(STATIC_IMPORT)) {
    withStaticImports(join(dirname(file), match[1]), seen)
  }
  return seen
}

/** An extension page: its scripts with their imports, and its stylesheets. */
function page(html) {
  const file = join(DIST, html)
  const seen = new Set()
  if (!existsSync(file)) {
    return [file]
  }
  for (const match of readFileSync(file, 'utf8').matchAll(HTML_ASSET)) {
    withStaticImports(join(DIST, match[1]), seen)
  }
  return [...seen]
}

const script = (name) => [...withStaticImports(join(DIST, name))]

const entries = [
  { name: 'Service worker (background.js)', path: script('background.js'), limit: '133.6 kB' },
  // Moved on purpose (17 Dec 2026): the page fills a saved card and offers to save a new one.
  { name: 'Content script (content.js)', path: script('content.js'), limit: '46.5 kB' },
  { name: 'Scribe content script (scribe.js)', path: script('scribe.js'), limit: '207.5 kB' },
  {
    name: 'Public-suffix list content script (psl.js)',
    path: script('psl.js'),
    limit: '51.1 kB'
  },
  {
    name: 'Scribe word list (english-words.txt)',
    path: script('english-words.txt'),
    limit: '385.7 kB'
  },
  { name: 'Side panel', path: page('src/sidepanel/index.html'), limit: '552.5 kB' },
  { name: 'Permissions page', path: page('src/permissions/index.html'), limit: '87.0 kB' },
  // Moved on purpose (1 Dec 2026): the card loads the language runtime so it reads in the user's language.
  { name: 'Save offer card (in-page frame)', path: page('src/offer/index.html'), limit: '26.2 kB' },
  { name: 'Login picker (in-page frame)', path: page('src/picker/index.html'), limit: '113.5 kB' },
  {
    name: 'Scribe access card (in-page frame)',
    path: page('src/scribe-access/index.html'),
    limit: '46.3 kB'
  }
]

module.exports = entries.map((entry) => ({ ...entry, gzip: true }))
