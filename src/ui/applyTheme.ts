// Paints the stored theme on <html data-theme>, which flips the vendored --og-* tokens, and
// keeps it current when Settings or the OS changes. A shell, excluded from coverage: the
// decision is resolveTheme in shared/prefs (tested).

import browser from 'webextension-polyfill'
import { parsePrefs, PREFS_KEY, resolveTheme, type ThemeMode } from '@shared/prefs/prefs'

export function applyTheme(): void {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  let mode: ThemeMode = 'system'
  const paint = () => {
    const theme = resolveTheme(mode, media.matches)
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
  }
  paint()
  media.addEventListener('change', paint)
  void browser.storage.local
    .get(PREFS_KEY)
    .then((stored) => {
      mode = parsePrefs(stored[PREFS_KEY]).theme
      paint()
    })
    .catch(() => undefined)
  browser.storage.local.onChanged.addListener((changes) => {
    if (changes[PREFS_KEY]) {
      mode = parsePrefs(changes[PREFS_KEY].newValue).theme
      paint()
    }
  })
}
