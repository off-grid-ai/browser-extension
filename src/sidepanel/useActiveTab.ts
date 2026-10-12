// The tab the panel is beside, and the tabs that close. A shell (excluded from coverage): tab
// ids need no `tabs` permission, and no URL is read.
//
//   side panel        the active tab of its own window
//   detached window   the active tab of the browser window it sits beside
//   opened as a tab   beside nothing, so one chat ('panel')

import { useEffect, useState } from 'react'
import browser from 'webextension-polyfill'
import type { ViewAction } from '@shared/chat/view-action'
import { TASK_TABS_KEY, chatTabFor } from '@shared/agent/task-tabs'

/** The chat to show beside a tab: a desktop task's tab shows the chat that started it. */
async function chatTab(tabId: number): Promise<ActiveTab> {
  const tabs = await browser.storage.session
    .get(TASK_TABS_KEY)
    .then((got) => got[TASK_TABS_KEY])
    .catch(() => undefined)
  return { chat: String(chatTabFor(tabs, tabId)), page: String(tabId) }
}

/**
 * `chat`: which chat to show (a desktop task's copy shows the chat that started it). `page`: the
 * tab actually in front, which a run reads and acts in. The same tab unless a task's copy is in
 * front.
 */
export interface ActiveTab {
  readonly chat: string
  readonly page: string
}

const PANEL: ActiveTab = { chat: 'panel', page: 'panel' }

export function useActiveTab(
  onClosed: (tab: string, action: ViewAction) => void
): ActiveTab | null {
  const [tab, setTab] = useState<ActiveTab | null>(null)
  useEffect(() => {
    // Unset until known: an activation before then, or in a panel opened as a tab, is ignored.
    let windowId: number | undefined
    /** The browser tab actually in front, before mapping a task's tab to its chat. */
    let front: number | undefined
    void besideTab()
      .then((t) => {
        windowId = t?.windowId
        front = t?.id
        if (t?.id === undefined) {
          setTab(PANEL)
        } else {
          void chatTab(t.id).then(setTab)
        }
      })
      .catch(() => setTab(PANEL))
    const activated = (info: browser.Tabs.OnActivatedActiveInfoType) => {
      if (info.windowId === windowId) {
        front = info.tabId
        void chatTab(info.tabId).then(setTab)
      }
    }
    const removed = (tabId: number) => onClosed(String(tabId), 'close-tab')
    // A task's copy can come to the front a moment before it is recorded as the chat's.
    const recorded = (changes: Record<string, unknown>, area: string) => {
      if (area === 'session' && TASK_TABS_KEY in changes && front !== undefined) {
        void chatTab(front).then(setTab)
      }
    }
    browser.storage.onChanged.addListener(recorded)
    browser.tabs.onActivated.addListener(activated)
    browser.tabs.onRemoved.addListener(removed)
    return () => {
      browser.storage.onChanged.removeListener(recorded)
      browser.tabs.onActivated.removeListener(activated)
      browser.tabs.onRemoved.removeListener(removed)
    }
  }, [onClosed])
  return tab
}

/** The browser tab the panel sits beside, or undefined when it is a tab itself. */
export async function besideTab(): Promise<browser.Tabs.Tab | undefined> {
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
