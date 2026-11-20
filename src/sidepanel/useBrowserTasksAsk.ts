// The one-time ask in the panel when Off Grid AI Desktop wants web tasks in this browser but
// "Let Off Grid AI tasks use this browser" has not granted all-sites access, so the desktop
// waits for a link this browser will not open. One click allows it; Allow or dismiss, it is not
// asked again (the switch in Settings > Tasks stays). A shell; the rule is
// shared/desktop/summary.ts.

import { useCallback, useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { BROWSER_TASKS_ASK, shouldAskBrowserTasks } from '@shared/desktop/summary'
import type { Notice } from './Banner'
import type { SiteAccess } from './useSiteAccess'

const ASKED_KEY = 'offgrid.browserTasksAsked.v1'

export function useBrowserTasksAsk(
  desktopWants: boolean,
  access: SiteAccess
): { notice: Notice; dismiss: () => void } | null {
  // Unknown until read: treated as asked, so the ask never flashes.
  const [asked, setAsked] = useState(true)
  useEffect(() => {
    void browser.storage.local
      .get(ASKED_KEY)
      .then((stored) => setAsked(stored[ASKED_KEY] === true))
      .catch(() => setAsked(true))
  }, [])
  const dismiss = useCallback(() => {
    setAsked(true)
    void browser.storage.local.set({ [ASKED_KEY]: true }).catch(() => undefined)
  }, [])
  if (!shouldAskBrowserTasks({ desktopWants, granted: access.granted, asked })) {
    return null
  }
  return {
    notice: {
      text: BROWSER_TASKS_ASK,
      tone: 'action',
      action: { label: 'Allow', run: () => void access.grant().then((ok) => ok && dismiss()) }
    },
    dismiss
  }
}
