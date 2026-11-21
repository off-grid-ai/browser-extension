// Redraws the panel in a newly picked language. A shell around app-language.ts (tested); excluded from
// coverage. Screens memoize their text, so the key change remounts them.

import { Fragment, useEffect, useState, type ReactNode } from 'react'
import browser from 'webextension-polyfill'
import { activeLocale } from '@offgrid/i18n'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'
import { applyPanelLanguage } from './app-language'

export function LanguageRoot({ children }: { children: ReactNode }) {
  const [code, setCode] = useState(() => activeLocale().code)
  useEffect(() => {
    const onChange = (changes: Record<string, browser.Storage.StorageChange>) => {
      if (changes[PREFS_KEY]) {
        void applyPanelLanguage(parsePrefs(changes[PREFS_KEY].newValue).language).then((locale) =>
          setCode(locale.code)
        )
      }
    }
    browser.storage.local.onChanged.addListener(onChange)
    return () => browser.storage.local.onChanged.removeListener(onChange)
  }, [])
  return <Fragment key={code}>{children}</Fragment>
}

/** The saved pick, read once before the first frame. */
export async function savedLanguage(): Promise<string | undefined> {
  try {
    return parsePrefs((await browser.storage.local.get(PREFS_KEY))[PREFS_KEY]).language
  } catch {
    return undefined
  }
}
