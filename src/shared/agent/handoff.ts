// Agent mode as Off Grid AI Desktop's web_use: the panel hands the task to the desktop, which
// plans it, decides each step and checks the page before it says done, working in the chat's
// own tab through this extension. The panel shows it as OGAM does (task-view.ts): one row with
// what it is doing and each step's screen, and its summary as the answer. Pure; the worker
// supplies the calls.
//
// The extension's own loop (run.ts) stays for when no paired Pro desktop is there to take it.

import type { DesktopTaskState } from '../desktop/link'
import type { AgentResult } from './run'
import { parseTaskView, type TaskFrame, type TaskView } from './task-view'
import { TASK_WAIT_MS } from './desktop-task-wait'

export const HANDOFF_TOOL = 'web_use'
/** Progress is polled faster than a plain wait: the user is watching it. */
export const HANDOFF_POLL_MS = 1500

/** A paired desktop that offers web_use (Pro) takes the task; otherwise the panel runs it. */
export function canHandOff(desktop: {
  readonly paired: boolean
  readonly tools: readonly { readonly name: string }[]
}): boolean {
  return desktop.paired && desktop.tools.some((t) => t.name === HANDOFF_TOOL)
}

/** Who runs an Agent task, and, when it is not the desktop, why: said as the run's first row. */
export type AgentRoute =
  { readonly desktop: true } | { readonly desktop: false; readonly why: string }

export const HERE_LABEL = 'Running in this browser'
/** The live link would not open: the desktop cannot reach this browser's tabs. */
export const NO_LINK =
  'Allow Off Grid AI on all sites so Off Grid AI Desktop can work in your tabs.'

export function routeAgent(s: {
  readonly paired: boolean
  readonly tools: readonly { readonly name: string }[]
  readonly tab: boolean
}): AgentRoute {
  if (!s.paired) {
    return { desktop: false, why: 'Off Grid AI Desktop is not paired.' }
  }
  if (!canHandOff(s)) {
    return { desktop: false, why: 'Web tasks in Off Grid AI Desktop need Pro.' }
  }
  return s.tab ? { desktop: true } : { desktop: false, why: 'There is no tab to work in.' }
}

const ENDED = new Set(['done', 'failed', 'stopped', 'waiting'])

/** The desktop's progress as OGAM's task row shows it: goal, status, action, steps. No plan. */
export function taskViewOf(state: DesktopTaskState | null, goal: string): TaskView {
  const status = parseTaskView({ status: state?.status ?? 'running' })?.status ?? 'running'
  return {
    goal,
    status,
    action: status === 'running' ? state?.action || state?.steps.at(-1) || '' : '',
    steps: state?.steps ?? []
  }
}

/** How a handed-over task ends in the chat. */
export function handoffResult(state: DesktopTaskState): AgentResult {
  const summary = state.summary.trim()
  switch (state.status) {
    case 'done':
      return { ok: true, answer: summary || 'Done.' }
    case 'waiting':
      return {
        ok: true,
        answer: `Off Grid AI Desktop needs you to continue this task.${summary ? ` ${summary}` : ''}`
      }
    case 'stopped':
      return { ok: false, kind: 'aborted', message: 'Stopped.' }
    default:
      return {
        ok: false,
        kind: 'desktop',
        message: summary || 'Off Grid AI Desktop could not finish this task.'
      }
  }
}

export interface HandoffDeps {
  /** Asks the desktop's web_use for the task, in the chat's tab. */
  start(goal: string): Promise<{
    readonly ok: boolean
    readonly output: string
    /** The task it started, when the desktop says; only that task's progress is followed. */
    readonly taskId?: string
  }>
  /** With the started task's id when the desktop gave one, so only that task is followed. */
  latest(since: number, taskId?: string): Promise<DesktopTaskState | null>
  stop(taskId: string): Promise<boolean>
  /** The task as it stands, sent when it changes. */
  task(view: TaskView): void
  /** The step screens captured since the last call, oldest first. */
  frames(): readonly TaskFrame[]
  frame(frame: TaskFrame): void
  sleep(ms: number): Promise<void>
  aborted(): boolean
  now(): number
  /**
   * The desktop task is over (ended, stopped, or never started), so what was lent to it, the
   * offered tab, is taken back. Not called while it still runs: waiting for the user, or past
   * the wait limit.
   */
  over?(): void
}

/** The task view, sent only when it changes, so the panel is not re-rendered for nothing. */
function viewSender(task: (v: TaskView) => void): (v: TaskView) => void {
  let last = ''
  return (view) => {
    const key = JSON.stringify(view)
    if (key !== last) {
      last = key
      task(view)
    }
  }
}

export async function runHandoff(deps: HandoffDeps, goal: string): Promise<AgentResult> {
  const result = await followHandoff(deps, goal)
  if (result.over) {
    deps.over?.()
  }
  return result.result
}

async function followHandoff(
  deps: HandoffDeps,
  goal: string
): Promise<{ result: AgentResult; over: boolean }> {
  // A little before now: the desktop may stamp the task as it accepts the call.
  const since = deps.now() - 5000
  const send = viewSender(deps.task)
  const flush = () => deps.frames().forEach(deps.frame)
  send(taskViewOf(null, goal))
  const started = await deps.start(goal)
  if (!started.ok) {
    send({ ...taskViewOf(null, goal), status: 'failed', action: '' })
    return {
      over: true,
      result: {
        ok: false,
        kind: 'desktop',
        message: started.output || 'The desktop did not start it.'
      }
    }
  }
  const deadline = deps.now() + TASK_WAIT_MS
  let state: DesktopTaskState | null = null
  while (deps.now() < deadline) {
    if (deps.aborted()) {
      // Stopped before the first progress arrived: the start's own id still stops it.
      const taskId = state?.taskId ?? started.taskId
      if (taskId) {
        await deps.stop(taskId).catch(() => false)
      }
      send({ ...taskViewOf(state, goal), status: 'stopped', action: '' })
      return { over: true, result: { ok: false, kind: 'aborted', message: 'Stopped.' } }
    }
    const latest = await deps.latest(since, started.taskId).catch(() => null)
    // Another chat's task in this browser is not this one's progress.
    const mine = latest && (!started.taskId || latest.taskId === started.taskId)
    state = (mine ? latest : null) ?? state
    flush()
    if (state) {
      send(taskViewOf(state, goal))
      if (ENDED.has(state.status)) {
        // Waiting for the user is the end of this run, not of the desktop's task.
        return { over: state.status !== 'waiting', result: handoffResult(state) }
      }
    }
    await deps.sleep(HANDOFF_POLL_MS)
  }
  return {
    over: false,
    result: {
      ok: true,
      answer: 'Still running in Off Grid AI Desktop after 30 minutes. Its result will appear there.'
    }
  }
}
