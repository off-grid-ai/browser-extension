// Agent mode as Off Grid AI Desktop's web_use: the panel hands the task to the desktop, which
// plans it, decides each step and checks the page before it says done, working in the chat's
// own tab through this extension. The panel shows the desktop's plan and steps as they happen
// and gives its summary as the answer. Pure; the worker supplies the calls.
//
// The extension's own loop (run.ts) stays for when no paired Pro desktop is there to take it.

import type { DesktopTaskState } from '../desktop/link'
import type { AgentResult, StepEvent } from './run'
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
export const DESKTOP_LABEL = 'Off Grid AI Desktop: web use'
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

const numbered = (plan: readonly string[]): string =>
  plan.map((p, i) => `${i + 1}. ${p}`).join(' · ')

function phaseRow(state: DesktopTaskState, i: number): StepEvent {
  const live = state.status === 'running' && i === state.phase
  const broke = (state.status === 'failed' || state.status === 'stopped') && i === state.phase
  const status = broke ? 'failed' : live ? 'running' : 'done'
  const now = state.action || state.steps.at(-1) || ''
  return {
    id: `desk-phase-${i}`,
    label: state.plan[i] ?? '',
    status,
    ...(live && now ? { summary: now } : {})
  }
}

/** The desktop's progress as the panel's step rows: the plan, then each phase reached. */
export function progressRows(state: DesktopTaskState): StepEvent[] {
  if (state.plan.length === 0) {
    const now = state.action || state.steps.at(-1) || 'Starting.'
    return [{ id: 'desk-plan', label: 'Making a plan', status: 'running', summary: now }]
  }
  const reached = state.status === 'done' ? state.plan.length : Math.max(state.phase, 0) + 1
  return [
    { id: 'desk-plan', label: 'Making a plan', status: 'done', summary: numbered(state.plan) },
    ...Array.from({ length: reached }, (_, i) => phaseRow(state, i))
  ]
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
  start(goal: string): Promise<{ readonly ok: boolean; readonly output: string }>
  latest(since: number): Promise<DesktopTaskState | null>
  stop(taskId: string): Promise<boolean>
  step(event: StepEvent): void
  sleep(ms: number): Promise<void>
  aborted(): boolean
  now(): number
}

/** Rows sent only when they change, so the panel is not re-rendered for nothing. */
function rowSender(step: (e: StepEvent) => void): (rows: readonly StepEvent[]) => void {
  const sent = new Map<string, string>()
  return (rows) => {
    for (const row of rows) {
      const key = JSON.stringify(row)
      if (sent.get(row.id) !== key) {
        sent.set(row.id, key)
        step(row)
      }
    }
  }
}

export async function runHandoff(deps: HandoffDeps, goal: string): Promise<AgentResult> {
  // A little before now: the desktop may stamp the task as it accepts the call.
  const since = deps.now() - 5000
  const send = rowSender(deps.step)
  send([{ id: 'desk-plan', label: 'Making a plan', status: 'running', summary: 'Starting.' }])
  const started = await deps.start(goal)
  if (!started.ok) {
    return {
      ok: false,
      kind: 'desktop',
      message: started.output || 'The desktop did not start it.'
    }
  }
  const deadline = deps.now() + TASK_WAIT_MS
  let state: DesktopTaskState | null = null
  while (deps.now() < deadline) {
    if (deps.aborted()) {
      if (state?.taskId) {
        await deps.stop(state.taskId).catch(() => false)
      }
      return { ok: false, kind: 'aborted', message: 'Stopped.' }
    }
    state = (await deps.latest(since).catch(() => null)) ?? state
    if (state) {
      send(progressRows(state))
      if (ENDED.has(state.status)) {
        return handoffResult(state)
      }
    }
    await deps.sleep(HANDOFF_POLL_MS)
  }
  return {
    ok: true,
    answer: 'Still running in Off Grid AI Desktop after 30 minutes. Its result will appear there.'
  }
}
