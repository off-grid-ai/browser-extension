// Site access: the one optional permission that makes the panel work on every tab.
//
// Asked for once, from a click (browsers require a user gesture), and kept in sync with what
// the browser reports, so revoking it in the browser's own settings is reflected here.
// A shell, excluded from coverage.

import { useCallback, useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { ALL_SITES } from '@shared/bridge/task-access'

export interface SiteAccess {
  /** null while checking. */
  readonly granted: boolean | null
  /** Must be called from a click handler. Resolves to whether access is now granted. */
  grant(): Promise<boolean>
  revoke(): Promise<void>
}

export function useSiteAccess(): SiteAccess {
  const [granted, setGranted] = useState<boolean | null>(null)

  useEffect(() => {
    const check = () =>
      void browser.permissions
        .contains(ALL_SITES)
        .then(setGranted)
        .catch(() => setGranted(false))
    check()
    browser.permissions.onAdded.addListener(check)
    browser.permissions.onRemoved.addListener(check)
    return () => {
      browser.permissions.onAdded.removeListener(check)
      browser.permissions.onRemoved.removeListener(check)
    }
  }, [])

  const grant = useCallback(async () => {
    try {
      const ok = await browser.permissions.request(ALL_SITES)
      setGranted(ok)
      return ok
    } catch {
      return false
    }
  }, [])

  const revoke = useCallback(async () => {
    await browser.permissions.remove(ALL_SITES).catch(() => false)
    setGranted(false)
  }, [])

  return { granted, grant, revoke }
}
