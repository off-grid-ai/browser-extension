// The choices the desktop-backed Settings tabs offer, worded as Off Grid AI Desktop words them
// (its Settings screen), built from the values the link accepts (bridge/settings.ts) so the
// two cannot drift apart. Pure.

import {
  BROWSER_TARGETS,
  CHECKPOINTS,
  IMAGE_SIZES,
  SCREENSHOT_SIZES,
  TASK_CONTEXTS,
  TASK_STRATEGIES,
  VISUAL_HISTORY
} from '../bridge/settings'

export interface Option<T> {
  readonly value: T
  readonly label: string
}

const STRATEGY: Record<(typeof TASK_STRATEGIES)[number], string> = {
  same_as_chat: 'Same as Chat',
  separate_specialist: 'Specialist',
  text_plus_specialist: 'Reasoning + Specialist',
  decision_plus_specialist: 'Decision + Reasoning + Specialist',
  decision_plus_reasoning: 'Decision + Reasoning'
}

const SCREENSHOT: Record<(typeof SCREENSHOT_SIZES)[number], string> = {
  compact: 'Compact · 1024 px',
  balanced: 'Balanced · 1440 px',
  large: 'Large · 1920 px'
}

export const BROWSER_OPTIONS: readonly Option<(typeof BROWSER_TARGETS)[number]>[] = [
  { value: 'in_app', label: 'Off Grid AI browser' },
  { value: 'default_browser', label: 'Default browser' }
]

export const STRATEGY_OPTIONS: readonly Option<string>[] = TASK_STRATEGIES.map((value) => ({
  value,
  label: STRATEGY[value]
}))

export const CONTEXT_OPTIONS: readonly Option<string>[] = TASK_CONTEXTS.map((value) => ({
  value,
  label: value === 'auto' ? 'Auto' : value.toUpperCase()
}))

export const SCREENSHOT_OPTIONS: readonly Option<string>[] = SCREENSHOT_SIZES.map((value) => ({
  value,
  label: SCREENSHOT[value]
}))

export const HISTORY_OPTIONS: readonly Option<number>[] = VISUAL_HISTORY.map((value) => ({
  value,
  label: value === 0 ? 'Current only' : `${value} prior screenshot${value === 1 ? '' : 's'}`
}))

export const CHECKPOINT_OPTIONS: readonly Option<number>[] = CHECKPOINTS.map((value) => ({
  value,
  label: `Every ${value} steps`
}))

export const IMAGE_SIZE_OPTIONS: readonly Option<number>[] = IMAGE_SIZES.map((value) => ({
  value,
  label: `${value} × ${value}`
}))
