import { describe, expect, it } from 'vitest'
import { NUMERIC_SETTINGS } from './settings'
import { reasoningBudgetLabel } from './text-settings'
describe('thinking budget', () => {
  it('labels budgets as the desktop does', () => {
    expect([0, 512, 2048].map(reasoningBudgetLabel)).toEqual([
      'Auto (unrestricted)',
      '512 tokens',
      '2K tokens'
    ])
  })
})

describe('numeric settings display', () => {
  it('names each numeric control once', () => {
    expect(new Set(NUMERIC_SETTINGS.map((setting) => setting.key)).size).toBe(
      NUMERIC_SETTINGS.length
    )
  })
})
