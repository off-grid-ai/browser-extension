// Take a note the worker left to open a screen, as "View saved logins for this site" in the
// in-field menu does. A shell; the note's rules are shared/inline/panel-route.ts.

import { useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import { PANEL_ROUTE_KEY, readPanelRoute, type PanelRoute } from '@shared/inline/panel-route'

/** The last route taken; `go` runs as each one arrives. */
export function usePanelRoute(go: (route: PanelRoute) => void): PanelRoute | null {
  const [last, setLast] = useState<PanelRoute | null>(null)
  useEffect(() => {
    const take = async () => {
      const stored = await browser.storage.session.get(PANEL_ROUTE_KEY).catch(() => ({}))
      const route = readPanelRoute((stored as Record<string, unknown>)[PANEL_ROUTE_KEY], Date.now())
      if (route) {
        await browser.storage.session.remove(PANEL_ROUTE_KEY)
        setLast(route)
        go(route)
      }
    }
    void take()
    const onChange = (changes: Record<string, browser.Storage.StorageChange>) => {
      if (changes[PANEL_ROUTE_KEY]?.newValue) {
        void take()
      }
    }
    browser.storage.session.onChanged.addListener(onChange)
    return () => browser.storage.session.onChanged.removeListener(onChange)
  }, [go])
  return last
}
