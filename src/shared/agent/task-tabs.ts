// Which chat a desktop task's tab belongs to. A task works in a copy of the chat's tab; the panel
// keeps showing that chat while the copy is in front, so the run, its live view and its answer
// stay in view. Kept in session storage: gone when the browser closes, and when the tab does.

/** Storage key: task tab id to the chat's tab id. */
export const TASK_TABS_KEY = 'offgrid.taskTabs.v1'

export type TaskTabs = Readonly<Record<string, number>>

/** The chat tab to show beside `tabId`: its owner when it is a task's tab, else itself. */
export function chatTabFor(tabs: unknown, tabId: number): number {
  const owner = (tabs as Record<string, unknown> | null | undefined)?.[String(tabId)]
  return typeof owner === 'number' && Number.isSafeInteger(owner) ? owner : tabId
}

export function withTaskTab(tabs: unknown, taskTabId: number, chatTabId: number): TaskTabs {
  return { ...(isTaskTabs(tabs) ? tabs : {}), [String(taskTabId)]: chatTabId }
}

export function withoutTab(tabs: unknown, tabId: number): TaskTabs {
  if (!isTaskTabs(tabs)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(tabs).filter(([task, chat]) => task !== String(tabId) && chat !== tabId)
  )
}

/**
 * The tab Take Over brings forward for the chat in `chatTabId`: the newest tab its task opened,
 * or the chat's own tab when the task works there. Tab ids only grow, so the highest is newest.
 */
export function takeoverTab(tabs: unknown, chatTabId: number): number {
  if (!isTaskTabs(tabs)) {
    return chatTabId
  }
  const owned = Object.entries(tabs)
    .filter(([, chat]) => chat === chatTabId)
    .map(([task]) => Number(task))
    .filter((id) => Number.isSafeInteger(id))
  return owned.length ? Math.max(...owned) : chatTabId
}

function isTaskTabs(v: unknown): v is TaskTabs {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Only tabs opened by the task belong in its browser tab group. */
export type TaskTabRegistration = 'created' | 'adopted' | 'child'

export const shouldGroupTaskTab = (kind: TaskTabRegistration): boolean => kind !== 'adopted'
