/// <reference types="vite/client" />
// Shows the extension in the language picked in Settings, else the browser's, else English (shared
// resolveLocale), and keeps it current when Settings changes. A shell, excluded from coverage: the
// decision is resolveLocale in @offgrid/i18n and parsePrefs in shared/prefs (both tested).
// Catalogs are separate chunks, and only the one in use is loaded.

import browser from 'webextension-polyfill'
import { resolveLocale, setCatalog, type Locale, type Strings } from '@offgrid/i18n'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'

const CATALOGS = import.meta.glob<Strings>(
  '../../node_modules/@offgrid/i18n/catalogs/*/extension.json',
  { import: 'default' }
)

const listeners = new Set<(locale: Locale) => void>()
let picked: string | undefined
// The newest load: a slower load for an earlier pick never replaces it.
let latest = 0

function browserLanguages(): readonly string[] {
  return navigator.languages.length ? navigator.languages : [navigator.language]
}

async function apply(): Promise<Locale> {
  const run = ++latest
  const locale = resolveLocale(browserLanguages(), picked)
  // Every shipped locale, English included, has a catalog file (the i18n check keeps it so).
  const load = CATALOGS[`../../node_modules/@offgrid/i18n/catalogs/${locale.code}/extension.json`]
  const strings = load ? await load() : null
  if (run === latest) {
    setCatalog(locale.code, strings)
    document.documentElement.lang = locale.tag
  }
  return locale
}

/** Turns on the catalog for the current language. Resolves once it is on, so the first paint is in it. */
export async function applyLanguage(): Promise<void> {
  const stored = await browser.storage.local.get(PREFS_KEY).catch(() => ({}))
  picked = parsePrefs((stored as Record<string, unknown>)[PREFS_KEY]).language
  await apply().catch(() => undefined)
  browser.storage.local.onChanged.addListener((changes) => {
    if (!changes[PREFS_KEY]) {
      return
    }
    const next = parsePrefs(changes[PREFS_KEY].newValue).language
    if (next === picked) {
      return
    }
    picked = next
    void apply().then((locale) => listeners.forEach((listener) => listener(locale)))
  })
}

/** Calls back after a new pick, once its catalog is on. Returns the unsubscribe. */
export function onLanguageChanged(listener: (locale: Locale) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
