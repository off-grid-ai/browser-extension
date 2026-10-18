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

/** The colour of the group a desktop task's tabs sit in. */
const TASK_GROUP_COLOR = 'green'

/** "OGA: <the task>", so each task's tabs read as that task. Without a label from the desktop
 *  (an older build), the site the task opened stands in. */
export function taskGroupTitle(label: string | undefined, url: string | undefined): string {
  const name = label?.trim()
  if (name) {
    return `OGA: ${name}`
  }
  try {
    return `OGA: ${new URL(url ?? '').hostname.replace(/^www\./, '')}`
  } catch {
    return 'OGA'
  }
}

/**
 * Put a task's tab in its own labelled group, so it is plain which tabs the desktop is driving.
 * A tab the task's page opened joins its opener's group. Chrome only (tabGroups); elsewhere the
 * tab is left as it is.
 */
async function showAsTaskTab(tabId: number, ownerTabId: number, label?: string): Promise<void> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (!chromeApi?.tabGroups?.query) {
    return
  }
  try {
    const tab = await chromeApi.tabs.get(tabId)
    const owner = ownerTabId === tabId ? tab : await chromeApi.tabs.get(ownerTabId)
    if (owner.id !== tab.id && owner.groupId >= 0) {
      await chromeApi.tabs.group({ tabIds: [tabId], groupId: owner.groupId })
      return
    }
    const title = taskGroupTitle(label, tab.pendingUrl ?? tab.url)
    const [existing] = await chromeApi.tabGroups.query({ windowId: tab.windowId, title })
    const groupId = await chromeApi.tabs.group({
      tabIds: [tabId],
      ...(existing ? { groupId: existing.id } : { createProperties: { windowId: tab.windowId } })
    })
    await chromeApi.tabGroups.update(groupId, { title, color: TASK_GROUP_COLOR, collapsed: false })
  } catch {
    // A label is a courtesy: the task runs the same without it.
  }
}

interface TaskTabEntry {
  tabId: number
  ownerTabId: number
  kind: TaskTabRegistration
  /** A few words naming the task, from the desktop; titles the tab's group. */
  label?: string | undefined
}

/** Register every task tab through the same storage and marker path. */
async function register({ tabId, ownerTabId, kind, label }: TaskTabEntry): Promise<void> {
  await write(TASK_TABS_KEY, async () => {
    const saved = (await browser.storage.session.get(TASK_TABS_KEY))[TASK_TABS_KEY]
    await browser.storage.session.set({
      [TASK_TABS_KEY]: withTaskTab(saved, tabId, chatTabFor(saved, ownerTabId))
    })
  })
  if (shouldGroupTaskTab(kind)) {
    await showAsTaskTab(tabId, ownerTabId, label)
  }
  await showTaskTab(tabId)
}

export function registerTaskTab(
  tabId: number,
  ownerTabId: number,
  kind: TaskTabRegistration
): Promise<void> {
  return register({ tabId, ownerTabId, kind })
}

/** A tab the desktop opened for a task: it owns itself, and its group is named for the task. */
export function registerCreatedTaskTab(tabId: number, label?: string): Promise<void> {
  return register({ tabId, ownerTabId: tabId, kind: 'created', label })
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
