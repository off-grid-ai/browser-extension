// The page's in-field vault and Scribe in the extension's language: the one picked in Settings, else
// the browser's (shared resolveLocale). The worker hands over the strings (shared/i18n/catalog-request).
// A shell over storage and messaging; the decision is resolveLocale and parsePrefs (both tested).
// Text already on the page keeps its language; anything drawn after a change uses the new one.

import browser from 'webextension-polyfill'
import { resolveLocale, setCatalog, SOURCE_LOCALE, type Strings } from '@offgrid/i18n'
import { envelope } from '@shared/messaging/contracts'
import { catalogRequest } from '@shared/i18n/catalog-request'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'

// The newest load: a slower answer for an earlier pick never replaces it.
let latest = 0

async function apply(picked: string | undefined): Promise<void> {
  const run = ++latest
  const languages = navigator.languages.length ? navigator.languages : [navigator.language]
  const locale = resolveLocale(languages, picked)
  if (locale.code === SOURCE_LOCALE.code) {
    setCatalog(locale.code, null)
    return
  }
  const reply = (await browser.runtime
    .sendMessage(envelope(catalogRequest(locale.code)))
    .catch(() => null)) as { payload?: Strings | null } | null
  if (run === latest) {
    setCatalog(locale.code, reply?.payload ?? null)
  }
}

let started = false

/** Load the language once per frame, and follow Settings from then on. */
export async function startPageLanguage(): Promise<void> {
  if (started) {
    return
  }
  started = true
  browser.storage.local.onChanged.addListener((changes) => {
    if (changes[PREFS_KEY]) {
      void apply(parsePrefs(changes[PREFS_KEY].newValue).language)
    }
  })
  const stored = await browser.storage.local.get(PREFS_KEY).catch(() => ({}))
  await apply(parsePrefs((stored as Record<string, unknown>)[PREFS_KEY]).language)
}
