// Vault and Scribe switched off in Settings → Features. The worker answers every page's vault and
// Scribe request, so this is where off is kept: a page that loaded before the switch gets nothing
// either. A shell around shared/prefs (tested).

import browser from 'webextension-polyfill'
import { parsePrefs, PREFS_KEY, type FeatureSwitches } from '@shared/prefs/prefs'

export async function featureSwitches(): Promise<FeatureSwitches> {
  const stored = await browser.storage.local.get(PREFS_KEY).catch(() => ({}))
  return parsePrefs((stored as Record<string, unknown>)[PREFS_KEY]).features
}

/** Runs `change` with the new switches whenever Settings changes them. */
export function onFeatureSwitches(change: (features: FeatureSwitches) => void): void {
  browser.storage.local.onChanged.addListener((changes) => {
    if (changes[PREFS_KEY]) {
      change(parsePrefs(changes[PREFS_KEY].newValue).features)
    }
  })
}
