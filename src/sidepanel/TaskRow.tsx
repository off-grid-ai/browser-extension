// A desktop web task in the chat, as mobile's task card shows one: "Using Web Use: goal" while it
// is in hand (running, paused, or waiting for the user), with its status, the tab's live screen
// and every saved one, what it needs, Desktop's controls, the plan and each step; "Web Use" once
// it settles, with a replay of each step's screen.
//
// While it runs its mark breathes and its status line cross-fades; the card springs to its new
// height as screens, the plan and steps arrive.

import { Desktop, Globe } from '@phosphor-icons/react'
import { AutoHeight, LiveStatus } from '@offgrid/operator-ui/operator/presence'
import {
  isTaskActive,
  taskTitle,
  type TaskControlIntent,
  type TaskFrame,
  type TaskGuidanceResult,
  type TaskView
} from '@shared/agent/task-view'
import { LiveDisclosure } from './LiveDisclosure'
import { SessionPlayback } from './task-card/SessionPlayback'
import { Activity, Plan, TaskInHand } from './task-card/TaskDetails'
import { TaskGuidance } from './task-card/TaskGuidance'

export function TaskRow(props: {
  readonly task: TaskView
  readonly toolName?: string
  readonly frames: readonly TaskFrame[]
  /** The turn is still open: the task may still be running. */
  readonly live: boolean
  readonly ms?: number
  /** Stop ends the whole turn, as the composer's Stop does. */
  readonly onStop?: () => void
  /** Pause, Continue, Resume or Take Over the task on Desktop. */
  readonly onControl?: (intent: Exclude<TaskControlIntent, 'stop'>) => void
  /** A detail or a correction for the task. */
  readonly onGuide?: (text: string) => void
  /** Desktop's answer to the last guidance sent. */
  readonly guidance?: TaskGuidanceResult
}) {
  const { task } = props
  // Waiting for the user or paused is the task in hand, not a finished one: it stays open.
  const running = props.live && isTaskActive(task.status)
  const ToolIcon = props.toolName === 'computer_use' ? Desktop : Globe
  const took = !running && props.ms !== undefined ? ` (${Math.round(props.ms / 1000)}s)` : ''
  return (
    <div data-testid="task-chat-card" aria-busy={running}>
      <LiveDisclosure
        live={running}
        testId={`tool-result-accordion-${props.toolName ?? 'web_use'}`}
        summary={
          // A long goal is cut to two lines; the whole of it is the hover title.
          <span
            title={task.goal}
            className={`inline-flex min-w-0 items-start gap-1.5 text-left ${running ? 'text-primary' : ''}`}
          >
            <ToolIcon size={12} aria-hidden="true" className={running ? 'animate-pulse' : ''} />
            <span className="line-clamp-2 min-w-0">
              {taskTitle(running ? task : { ...task, status: 'done' }, props.toolName)}
              {took}
            </span>
          </span>
        }
      >
        <AutoHeight className="flex flex-col gap-2">
          {running && task.statusLabel && (
            <span data-testid="task-status-label" className="text-meta text-primary">
              <LiveStatus as="span" className="block min-h-0 text-meta text-primary">
                {task.statusLabel}
              </LiveStatus>
            </span>
          )}
          <SessionPlayback frames={props.frames} live={running} />
          {running && (
            <TaskInHand
              task={task}
              onControl={(intent) =>
                intent === 'stop' ? props.onStop?.() : props.onControl?.(intent)
              }
            />
          )}
          {running && props.onGuide && (
            <TaskGuidance
              onGuide={props.onGuide}
              {...(props.guidance ? { result: props.guidance } : {})}
            />
          )}
          <Plan task={task} />
          <Activity steps={task.steps} />
        </AutoHeight>
      </LiveDisclosure>
    </div>
  )
}
