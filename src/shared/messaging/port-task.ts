// The chat port's frames for the Desktop task a run started: the panel's controls and guidance
// for it, and the task's row, screens and answers back. Pure; validated like every port frame.

import {
  isTaskControlIntent,
  parseTaskFrame,
  parseTaskGuidanceResult,
  parseTaskView,
  TASK_GUIDE_MAX_CHARS,
  type TaskControlIntent,
  type TaskFrame,
  type TaskGuidanceResult,
  type TaskView
} from '../agent/task-view'

export type TaskCommand =
  /** Pause, Continue, Resume or Take Over the task the open run started. */
  | { readonly type: 'control'; readonly intent: TaskControlIntent }
  /** A detail or a correction for the task the open run started. */
  | { readonly type: 'guide'; readonly text: string }

export type TaskEvent =
  /** The Desktop task the run started: its row. */
  | { readonly type: 'task'; readonly task: TaskView }
  /** One step's screen for that task, in order. Memory only. */
  | { readonly type: 'taskFrame'; readonly frame: TaskFrame }
  /** Desktop's answer to guidance the user sent that task. */
  | { readonly type: 'taskGuidance'; readonly result: TaskGuidanceResult }

export function parseTaskCommand(frame: Record<string, unknown>): TaskCommand | null {
  if (frame.type === 'control') {
    return isTaskControlIntent(frame.intent) ? { type: 'control', intent: frame.intent } : null
  }
  const text = typeof frame.text === 'string' ? frame.text : ''
  return frame.type === 'guide' && text.trim() && text.length <= TASK_GUIDE_MAX_CHARS
    ? { type: 'guide', text }
    : null
}

export const TASK_EVENT_PARSERS: Record<
  TaskEvent['type'],
  (frame: Record<string, unknown>) => TaskEvent | null
> = {
  task: (f) => {
    const task = parseTaskView(f.task)
    return task ? { type: 'task', task } : null
  },
  taskFrame: (f) => {
    const shot = parseTaskFrame(f.frame)
    return shot ? { type: 'taskFrame', frame: shot } : null
  },
  taskGuidance: (f) => ({ type: 'taskGuidance', result: parseTaskGuidanceResult(f.result) })
}
