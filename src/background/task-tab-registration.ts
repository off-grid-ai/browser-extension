// Browser calls for task-tab registration. Child-tab policy is in shared/bridge/child-tab.
import browser from 'webextension-polyfill'
import {
  TASK_TABS_KEY,
  chatTabFor,
  withTaskTab,
  withoutTab,
  shouldGroupTaskTab,
  type TaskTabRegistration
} from '@shared/agent/task-tabs'
import { exclusive } from '@shared/storage/lock'
import { followChildTab } from '@shared/bridge/child-tab'
import type { BrowserSocket } from '@shared/bridge/socket-client'
import { showTaskTab } from './task-tab'

const write = exclusive(globalThis.navigator?.locks)

/** What the user sees on the tabs a desktop task works in. */
const TASK_GROUP = { title: 'Off Grid AI', color: 'green' } as const

/**
 * Put a task's tab in the "Off Grid AI" group of its window, so it is plain which tab the desktop
 * is driving. Chrome only (tabGroups); elsewhere the tab is left as it is.
 */
async function showAsTaskTab(tabId: number): Promise<void> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (!chromeApi?.tabGroups?.query) {
    return
  }
  try {
    const tab = await chromeApi.tabs.get(tabId)
    const [existing] = await chromeApi.tabGroups.query({
      windowId: tab.windowId,
      title: TASK_GROUP.title
    })
    const groupId = await chromeApi.tabs.group({
      tabIds: [tabId],
      ...(existing ? { groupId: existing.id } : { createProperties: { windowId: tab.windowId } })
    })
    await chromeApi.tabGroups.update(groupId, { ...TASK_GROUP, collapsed: false })
  } catch {
    // A label is a courtesy: the task runs the same without it.
  }
}

/** Register every task tab through the same storage and marker path. */
export async function registerTaskTab(
  tabId: number,
  ownerTabId: number,
  kind: TaskTabRegistration
): Promise<void> {
  await write(TASK_TABS_KEY, async () => {
    const saved = (await browser.storage.session.get(TASK_TABS_KEY))[TASK_TABS_KEY]
    await browser.storage.session.set({
      [TASK_TABS_KEY]: withTaskTab(saved, tabId, chatTabFor(saved, ownerTabId))
    })
  })
  if (shouldGroupTaskTab(kind)) {
    await showAsTaskTab(tabId)
  }
  await showTaskTab(tabId)
}

/** Wire browser tab records to shared policy, and remove only the closed tab's entries. */
export function registerTaskTabListeners(currentSocket: () => BrowserSocket | null): void {
  browser.tabs.onCreated.addListener((tab) => {
    void followChildTab(tab, { socket: currentSocket(), register: registerTaskTab }).catch(
      () => undefined
    )
  })
  browser.tabs.onRemoved.addListener((tabId) => {
    currentSocket()?.emit({ event: 'tab.removed', tabId, data: {} })
    void write(TASK_TABS_KEY, async () => {
      const saved = (await browser.storage.session.get(TASK_TABS_KEY))[TASK_TABS_KEY]
      await browser.storage.session.set({ [TASK_TABS_KEY]: withoutTab(saved, tabId) })
    }).catch(() => undefined)
  })
}
