// The tab the panel is beside, and the tabs that close. A shell (excluded from coverage): tab
// ids need no `tabs` permission, and no URL is read.
//
//   side panel        the active tab of its own window
//   detached window   the active tab of the browser window it sits beside
//   opened as a tab   beside nothing, so one chat ('panel')

import { useEffect, useState } from 'react'
import browser from 'webextension-polyfill'

export function useActiveTab(onClosed: (tab: string) => void): string | null {
  const [tab, setTab] = useState<string | null>(null)
  useEffect(() => {
    // Unset until known: an activation before then, or in a panel opened as a tab, is ignored.
    let windowId: number | undefined
    void besideTab()
      .then((t) => {
        windowId = t?.windowId
        setTab(t?.id !== undefined ? String(t.id) : 'panel')
      })
      .catch(() => setTab('panel'))
    const activated = (info: browser.Tabs.OnActivatedActiveInfoType) => {
      if (info.windowId === windowId) {
        setTab(String(info.tabId))
      }
    }
    const removed = (tabId: number) => onClosed(String(tabId))
    browser.tabs.onActivated.addListener(activated)
    browser.tabs.onRemoved.addListener(removed)
    return () => {
      browser.tabs.onActivated.removeListener(activated)
      browser.tabs.onRemoved.removeListener(removed)
    }
  }, [onClosed])
  return tab
}

/** The browser tab the panel sits beside, or undefined when it is a tab itself. */
async function besideTab(): Promise<browser.Tabs.Tab | undefined> {
  const self = await browser.tabs.getCurrent()
  if (self) {
    const own = await browser.windows.get(self.windowId ?? -1)
    if (own.type === 'normal') {
      return undefined
    }
  }
  // A detached panel window is itself the last focused window: look past it to the browser's.
  const [tab] = await browser.tabs.query(
    self ? { active: true, windowType: 'normal' } : { active: true, currentWindow: true }
  )
  return tab
}
