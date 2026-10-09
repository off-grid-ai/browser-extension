// A desktop task's state as tasks.latest reports it, read defensively. Pure.
//
// The plan, phase, steps and action are newer fields (desktop task-progress.ts): an older desktop
// sends only status and summary, which reads as a task with no progress to show yet.

import type { DesktopTaskState } from './link'

const MAX_PHASES = 7
const MAX_STEPS = 6
const MAX_TEXT = 400

const text = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '')
const texts = (v: unknown, max: number): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string')
        .map(text)
        .slice(-max)
    : []

export function parseTaskState(raw: unknown): DesktopTaskState | null {
  const r = raw as Record<string, unknown> | null
  if (!r || typeof r !== 'object' || typeof r.status !== 'string') {
    return null
  }
  const plan = texts(r.plan, MAX_PHASES)
  const phase = Number.isSafeInteger(r.phase) ? (r.phase as number) : -1
  return {
    taskId: text(r.taskId),
    status: r.status,
    summary: text(r.summary),
    plan,
    phase: phase >= 0 && phase < plan.length ? phase : -1,
    steps: texts(r.steps, MAX_STEPS),
    action: text(r.action)
  }
}
