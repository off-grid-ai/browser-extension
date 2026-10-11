// A desktop web task in the chat, as OGAM shows one (ToolMessages.tsx, the task card and its
// step replay): one row, "Using Web Use: goal" while it runs, "Web Use" after, and a replay of
// each step (the screen, what was done, where). The raw plan is not shown. Pure.

export const TASK_TOOL_LABEL = 'Web Use'

export type TaskStatus = 'running' | 'done' | 'failed' | 'stopped' | 'waiting'

export interface TaskView {
  readonly goal: string
  readonly status: TaskStatus
  /** What it is doing right now (empty when settled). */
  readonly action: string
  /** What it did, in order. */
  readonly steps: readonly string[]
}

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
  return task.status === 'running' ? `Using ${label}: ${task.goal}` : label
}

const STATUSES: ReadonlySet<string> = new Set(['running', 'done', 'failed', 'stopped', 'waiting'])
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
  return {
    goal: text(t.goal),
    status: t.status as TaskStatus,
    action: text(t.action),
    steps: Array.isArray(t.steps)
      ? t.steps
          .filter((s): s is string => typeof s === 'string')
          .map(text)
          .slice(-MAX_STEPS)
      : []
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
