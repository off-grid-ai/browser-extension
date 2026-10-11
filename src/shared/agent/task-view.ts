// A desktop web task in the chat, as OGAM shows one (ToolMessages.tsx, the task card and its
// step replay): one row, "Using Web Use: goal" while it runs, "Web Use" after, and a replay of
// each step (the screen, what was done, where). The raw plan is not shown. Pure.

export const TASK_TOOL_LABEL = 'Web Use'

/** `waiting`: a step only the user can do. `paused`: held by the user. */
export type TaskStatus = 'running' | 'waiting' | 'paused' | 'done' | 'failed' | 'stopped'

/**
 * The controls Desktop accepts for a task (@offgrid/automation's control intents). Desktop
 * decides which apply and how each is labelled; the panel only renders what it sends.
 */
export const TASK_CONTROL_INTENTS = ['pause', 'resume', 'stop', 'takeover'] as const
export type TaskControlIntent = (typeof TASK_CONTROL_INTENTS)[number]

export interface TaskControl {
  readonly intent: TaskControlIntent
  /** Desktop's wording: Continue for a step the user did, Resume after a pause, Take Over. */
  readonly label: string
}

export interface TaskView {
  readonly goal: string
  readonly status: TaskStatus
  /** Running: what it is doing. Waiting or paused: why. Empty when settled. */
  readonly action: string
  /** What it did, in order. */
  readonly steps: readonly string[]
  /** What the user can do to the task now. Absent from an older Desktop. */
  readonly controls?: readonly TaskControl[]
  /** Desktop's wording for the status: Running, Waiting for you, Paused. */
  readonly statusLabel?: string
  /** The plan's phases in order, and which one is in hand (-1 before the first). */
  readonly plan?: readonly string[]
  readonly phase?: number
}

/** Still the agent's or the user's to finish: shown live, with its controls. */
export const isTaskActive = (status: TaskStatus): boolean =>
  status === 'running' || status === 'waiting' || status === 'paused'

/** A terminal task must release its page marker, even without Desktop's detach. */
export const taskTabReleaseDue = (status: TaskStatus): boolean => !isTaskActive(status)

export const isTaskControlIntent = (v: unknown): v is TaskControlIntent =>
  (TASK_CONTROL_INTENTS as readonly unknown[]).includes(v)

/** One step's screen: a capture of the tab after the step, what was done, and where. */
export interface TaskFrame {
  /** JPEG data URI. Kept in the panel's memory only: never saved, never synced. */
  readonly image: string
  readonly label: string
  /** Where it acted, as a fraction of the screen. */
  readonly at?: { readonly x: number; readonly y: number }
}

/** The row's title, OGAM's wording. */
export const taskTitle = (task: TaskView, toolName = 'web_use'): string => {
  const label = toolName === 'computer_use' ? 'Computer Use' : TASK_TOOL_LABEL
  return isTaskActive(task.status) ? `Using ${label}: ${task.goal}` : label
}

const STATUSES: ReadonlySet<string> = new Set([
  'running',
  'waiting',
  'paused',
  'done',
  'failed',
  'stopped'
])
const MAX_CONTROLS = TASK_CONTROL_INTENTS.length
const MAX_PLAN = 12
const MAX_LABEL = 40

function parseControls(raw: unknown): TaskControl[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined
  }
  const controls: TaskControl[] = []
  for (const c of raw.slice(0, MAX_CONTROLS)) {
    const control = c as { intent?: unknown; label?: unknown } | null
    if (
      isTaskControlIntent(control?.intent) &&
      typeof control.label === 'string' &&
      control.label.trim() &&
      !controls.some((known) => known.intent === control.intent)
    ) {
      controls.push({ intent: control.intent, label: control.label.slice(0, MAX_LABEL) })
    }
  }
  return controls
}
const MAX_TEXT = 300
const MAX_STEPS = 30
/** A capture, at most (a scaled JPEG is far under this). */
export const MAX_FRAME_CHARS = 600_000
const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/

const text = (v: unknown): string => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '')

export function parseTaskView(raw: unknown): TaskView | null {
  const t = raw as Record<string, unknown> | null
  if (!t || typeof t !== 'object' || typeof t.status !== 'string' || !STATUSES.has(t.status)) {
    return null
  }
  const controls = parseControls(t.controls)
  const plan = Array.isArray(t.plan)
    ? t.plan
        .filter((p): p is string => typeof p === 'string')
        .map(text)
        .slice(0, MAX_PLAN)
    : []
  return {
    goal: text(t.goal),
    status: t.status as TaskStatus,
    action: text(t.action),
    steps: Array.isArray(t.steps)
      ? t.steps
          .filter((s): s is string => typeof s === 'string')
          .map(text)
          .slice(-MAX_STEPS)
      : [],
    ...(controls ? { controls } : {}),
    ...(typeof t.statusLabel === 'string' && t.statusLabel
      ? { statusLabel: text(t.statusLabel) }
      : {}),
    ...(plan.length
      ? { plan, phase: Number.isSafeInteger(t.phase) ? Math.min(Number(t.phase), plan.length) : -1 }
      : {})
  }
}

const fraction = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1

export function parseTaskFrame(raw: unknown): TaskFrame | null {
  const f = raw as Record<string, unknown> | null
  if (
    !f ||
    typeof f.image !== 'string' ||
    f.image.length > MAX_FRAME_CHARS ||
    !JPEG.test(f.image)
  ) {
    return null
  }
  const at = f.at as { x?: unknown; y?: unknown } | undefined
  return {
    image: f.image,
    label: text(f.label),
    ...(at && fraction(at.x) && fraction(at.y) ? { at: { x: at.x, y: at.y } } : {})
  }
}

/** What a desktop step did, from its Playwright tool and arguments, as a person would say it. */
export function frameLabel(tool: string, args: Record<string, unknown>): string {
  const element = typeof args.element === 'string' && args.element ? args.element : 'the page'
  const value = (v: unknown) => (typeof v === 'string' ? v.slice(0, 60) : '')
  switch (tool) {
    case 'browser_navigate': {
      const url = value(args.url)
      try {
        return `Opened ${new URL(url).host}`
      } catch {
        return 'Opened a page'
      }
    }
    case 'browser_click':
      return `Clicked ${element}`
    case 'browser_type':
      return `Typed "${value(args.text)}" into ${element}`
    case 'browser_select_option':
      return `Chose ${Array.isArray(args.values) ? args.values.join(', ') : 'an option'} in ${element}`
    case 'browser_press_key':
      return `Pressed ${value(args.key) || 'a key'}`
    case 'browser_hover':
      return `Pointed at ${element}`
    case 'browser_snapshot':
      return 'Read the page'
    default:
      return 'Worked on the page'
  }
}

/** Stop, for a Desktop too old to send its controls: the row always offered it while running. */
const STOP_ONLY: readonly TaskControl[] = [{ intent: 'stop', label: 'Stop' }]

/** The buttons the row shows for a task in hand: Desktop's, or Stop from an older Desktop. */
export function taskRowControls(task: TaskView): readonly TaskControl[] {
  if (!isTaskActive(task.status)) {
    return []
  }
  return task.controls ?? (task.status === 'running' ? STOP_ONLY : [])
}

/** What the row says above its controls: what it is doing, or what it needs from the user. */
export function taskRowStatus(task: TaskView): string {
  if (task.status === 'waiting') {
    return task.action
      ? `Needs you: ${task.action}`
      : 'Needs you: finish this step in the tab, then press Continue.'
  }
  if (task.status === 'paused') {
    return task.action ? `Paused: ${task.action}` : 'Paused.'
  }
  return task.action || 'Starting.'
}

/** How often the task tab's banner is shown again while its task is in hand. */
export const TASK_TAB_SHOW_MS = 15_000

/**
 * Time to show the task tab's banner again: the task is in hand and it has not been shown for a
 * while. A model thinking, or a user doing a step, sends nothing to the page for minutes, and
 * the banner clears itself after a minute without a step.
 */
export const taskTabShowDue = (status: TaskStatus, lastShownAt: number, now: number): boolean =>
  isTaskActive(status) && now - lastShownAt >= TASK_TAB_SHOW_MS

export type PlanState = 'done' | 'now' | 'next'

/** The plan as mobile's task card shows it: each phase done, in hand now, or next. */
export function planRows(task: TaskView): readonly { title: string; state: PlanState }[] {
  const phase = task.phase ?? -1
  const active = isTaskActive(task.status)
  return (task.plan ?? []).map((title, index) => ({
    title,
    state:
      task.status === 'done' || index < phase ? 'done' : active && index === phase ? 'now' : 'next'
  }))
}

/** Where the task's screens are being looked at: the live screen, or saved screen `index`. */
export interface PlaybackPlace {
  readonly reviewing: boolean
  readonly index: number
}

export interface PlaybackView {
  /** The saved screen shown, or null for the live (newest) screen. */
  readonly selected: number | null
  readonly label: string
  readonly canBack: boolean
  readonly canForward: boolean
}

/**
 * Mobile's session playback rules. While the task runs it shows the live screen; Back steps into
 * the saved screens, and Forward past the newest returns to live. Once it settles it is a replay.
 */
export function playbackView(place: PlaybackPlace, count: number, live: boolean): PlaybackView {
  const last = Math.max(count - 1, 0)
  const index = Math.min(place.index, last)
  const selected = count === 0 || (live && !place.reviewing) ? null : index
  return {
    selected,
    label: selected === null ? 'Live' : `Step ${selected + 1} of ${count}`,
    canBack: count > 0 && (selected === null || selected > 0),
    canForward: live ? place.reviewing : selected !== null && selected < last
  }
}

/** One step back: from live into the newest saved screen, otherwise the one before. */
export function playbackBack(place: PlaybackPlace, count: number, live: boolean): PlaybackPlace {
  if (live && !place.reviewing) {
    return { reviewing: true, index: Math.max(count - 1, 0) }
  }
  return { reviewing: place.reviewing, index: Math.max(0, place.index - 1) }
}

/** One step forward: past the newest saved screen of a running task is live again. */
export function playbackForward(place: PlaybackPlace, count: number, live: boolean): PlaybackPlace {
  if (live && place.index >= count - 1) {
    return { reviewing: false, index: place.index }
  }
  return { reviewing: place.reviewing, index: Math.min(Math.max(count - 1, 0), place.index + 1) }
}

/**
 * What a debugger command did, as a person would say it, for the step's screen. Null for the
 * commands that only read or set up: one click is a press and a release, and only the release
 * gets a screen.
 */
export function cdpFrameLabel(method: string, params: unknown): string | null {
  const p = (params ?? {}) as { type?: unknown; text?: unknown; key?: unknown }
  switch (method) {
    case 'Input.dispatchMouseEvent':
      return p.type === 'mouseReleased' ? 'Clicked' : null
    case 'Input.insertText':
      return 'Typed'
    case 'Input.dispatchKeyEvent':
      return p.type === 'keyUp' && typeof p.key === 'string' && p.key.length > 1
        ? `Pressed ${p.key}`
        : null
    case 'Page.navigate':
      return 'Opened a page'
    default:
      return null
  }
}

/** Guidance the user sends a running task, at most (Desktop's limit, task-guidance.ts). */
export const TASK_GUIDE_MAX_CHARS = 2000

/** Desktop's answer to guidance: taken for the next step, or why not. */
export interface TaskGuidanceResult {
  readonly accepted: boolean
  readonly reason: string
}

export function parseTaskGuidanceResult(raw: unknown): TaskGuidanceResult {
  const r = raw as Partial<TaskGuidanceResult> | null
  return {
    accepted: r?.accepted === true,
    reason: typeof r?.reason === 'string' ? r.reason.slice(0, 300) : ''
  }
}
