/// <reference types="vite/client" />
// The panel's language: the person's pick (Settings → Language), else the browser's language, else
// English (shared resolveLocale). Catalogs are separate chunks, and only the one in use is loaded.

import { resolveLocale, setCatalog, type Locale, type Strings } from '@offgrid/i18n'

const CATALOGS = import.meta.glob<Strings>(
  '../../node_modules/@offgrid/i18n/catalogs/*/extension.json',
  { import: 'default' }
)

/** The languages this browser prefers, best first. */
export function browserLanguages(): readonly string[] {
  return navigator.languages.length ? navigator.languages : [navigator.language]
}

/** Loads and turns on the catalog for the panel's language. Resolves to the locale now in use. */
export async function applyPanelLanguage(picked?: string): Promise<Locale> {
  const locale = resolveLocale(browserLanguages(), picked)
  // Every shipped locale, English included, has a catalog file (the i18n check keeps it so).
  const load = CATALOGS[`../../node_modules/@offgrid/i18n/catalogs/${locale.code}/extension.json`]!
  setCatalog(locale.code, await load())
  document.documentElement.lang = locale.tag
  return locale
}
