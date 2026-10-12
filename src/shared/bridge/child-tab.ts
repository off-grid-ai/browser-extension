import type { TaskTabRegistration } from '../agent/task-tabs'
import type { SocketEvent } from './socket'

/** Browser tab metadata only. No identity is taken from page content. */
export interface ChildTab {
  readonly id?: number
  readonly openerTabId?: number
  readonly pendingUrl?: string
  readonly url?: string
  readonly title?: string
}

/** Follow a child only while its opener belongs to the current task. */
export function isTaskChild(
  tab: ChildTab,
  taskTabs: ReadonlySet<number>,
  running: boolean
): boolean {
  return running && tab.openerTabId !== undefined && taskTabs.has(tab.openerTabId)
}

/** Register before reporting so Desktop can drive the child as soon as it sees the event. */
export async function followChildTab(
  tab: ChildTab,
  context: {
    socket: { readonly taskTabs: ReadonlySet<number>; emit(event: SocketEvent): void } | null
    register(tabId: number, owner: number, kind: TaskTabRegistration): Promise<void>
  }
): Promise<void> {
  const { socket, register } = context
  if (!socket || !isTaskChild(tab, socket.taskTabs, socket.taskTabs.size > 0)) {
    return
  }
  if (tab.id === undefined || tab.openerTabId === undefined) {
    return
  }
  await register(tab.id, tab.openerTabId, 'child')
  socket.emit({
    event: 'tab.opened',
    tabId: tab.id,
    data: {
      tabId: tab.id,
      openerTabId: tab.openerTabId,
      url: tab.pendingUrl ?? tab.url ?? '',
      title: tab.title ?? ''
    }
  })
}
