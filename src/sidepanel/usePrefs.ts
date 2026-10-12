// Panel preferences in storage.local. A shell around shared/prefs (tested); excluded from
// coverage. Listens for changes so two open panels stay in agreement.

import { useCallback, useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { DEFAULT_PREFS, parsePrefs, PREFS_KEY, updatePrefs, type Prefs } from '@shared/prefs/prefs'

export function usePrefs(): [Prefs, (change: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS)

  useEffect(() => {
    void browser.storage.local
      .get(PREFS_KEY)
      .then(async (stored) => {
        const next = parsePrefs(stored[PREFS_KEY])
        setPrefs(next)
        // Remove obsolete Desktop voice preferences from the stored panel preferences.
        await browser.storage.local.set({ [PREFS_KEY]: next })
      })
      .catch(() => undefined)
    const onChange = (changes: Record<string, browser.Storage.StorageChange>) => {
      if (changes[PREFS_KEY]) {
        setPrefs(parsePrefs(changes[PREFS_KEY].newValue))
      }
    }
    browser.storage.local.onChanged.addListener(onChange)
    return () => browser.storage.local.onChanged.removeListener(onChange)
  }, [])

  const update = useCallback((change: Partial<Prefs>) => {
    setPrefs((current) => {
      const next = updatePrefs(current, change)
      void browser.storage.local.set({ [PREFS_KEY]: next }).catch(() => undefined)
      return next
    })
  }, [])

  return [prefs, update]
}
