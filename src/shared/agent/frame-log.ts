// The step screens of desktop tasks the panel is watching, per tab, until the panel takes them.
// Pure. Only a tab with a task the panel handed over is recorded; any other tab, nothing.

import type { TaskFrame } from './task-view'

/** Screens held for one tab before the panel takes them, at most. */
export const MAX_PENDING_FRAMES = 10

export interface FrameLog {
  watch(tabId: number): void
  unwatch(tabId: number): void
  watching(tabId: number): boolean
  push(tabId: number, frame: TaskFrame): void
  /** The task works in `taskTabId` for the chat watching `tabId` (a copy of its tab). */
  follow(tabId: number, taskTabId: number): void
  /** The screens since the last take, oldest first. */
  take(tabId: number): TaskFrame[]
}

export function createFrameLog(): FrameLog {
  const pending = new Map<number, TaskFrame[]>()
  /** A task's tab, to the chat tab that watches it. */
  const workingFor = new Map<number, number>()
  const owner = (tabId: number): number => workingFor.get(tabId) ?? tabId
  return {
    watch: (tabId) => {
      pending.set(tabId, [])
    },
    unwatch(tabId) {
      pending.delete(tabId)
      for (const [task, chat] of workingFor) if (chat === tabId) workingFor.delete(task)
    },
    watching: (tabId) => pending.has(owner(tabId)),
    follow(tabId, taskTabId) {
      if (pending.has(tabId) && taskTabId !== tabId) workingFor.set(taskTabId, tabId)
    },
    push(tabId, frame) {
      const list = pending.get(owner(tabId))
      if (list) {
        list.push(frame)
        list.splice(0, Math.max(0, list.length - MAX_PENDING_FRAMES))
      }
    },
    take(tabId) {
      const list = pending.get(tabId)
      if (!list) {
        return []
      }
      pending.set(tabId, [])
      return list
    }
  }
}
