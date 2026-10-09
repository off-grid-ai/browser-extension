import { describe, expect, it } from 'vitest'
import { TASK_STRATEGIES, VISUAL_HISTORY } from '../bridge/settings'
import {
  CHECKPOINT_OPTIONS,
  CONTEXT_OPTIONS,
  HISTORY_OPTIONS,
  IMAGE_SIZE_OPTIONS,
  SCREENSHOT_OPTIONS,
  STRATEGY_OPTIONS
} from './settings-options'

describe('desktop settings choices', () => {
  it('offers exactly the values the link accepts, in the desktop’s words', () => {
    expect(STRATEGY_OPTIONS.map((o) => o.value)).toEqual([...TASK_STRATEGIES])
    expect(STRATEGY_OPTIONS[0]).toEqual({ value: 'same_as_chat', label: 'Same as Chat' })
    expect(HISTORY_OPTIONS.map((o) => o.value)).toEqual([...VISUAL_HISTORY])
    expect(HISTORY_OPTIONS.map((o) => o.label).slice(0, 3)).toEqual([
      'Current only',
      '1 prior screenshot',
      '2 prior screenshots'
    ])
    expect(CONTEXT_OPTIONS.map((o) => o.label)).toEqual(['Auto', '16K', '32K'])
    expect(SCREENSHOT_OPTIONS.at(-1)?.label).toBe('Large · 1920 px')
    expect(CHECKPOINT_OPTIONS[0]?.label).toBe('Every 8 steps')
    expect(IMAGE_SIZE_OPTIONS.at(-1)).toEqual({ value: 1024, label: '1024 × 1024' })
  })
})
