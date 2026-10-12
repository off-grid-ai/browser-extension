import { describe, expect, it } from 'vitest'
import {
  currentOnly,
  roleOptions,
  desktopOptions,
  modelOptions,
  strategyOptions,
  IMAGE_SIZE_OPTIONS,
  UPDATE_DESKTOP
} from './settings-options'

describe('Desktop choice display', () => {
  it('renders only Desktop values, including new values', () => {
    expect(desktopOptions([777, 1234], 777)).toEqual([
      { value: 777, label: '777' },
      { value: 1234, label: '1234' }
    ])
    expect(desktopOptions(['new'], 'new', (value) => value.toUpperCase())).toEqual([
      { value: 'new', label: 'NEW' }
    ])
    expect(desktopOptions([], 'current')).toEqual([])
    expect(modelOptions([{ id: 'x', label: 'Desktop label' }], 'x')).toEqual([
      { value: 'x', label: 'Desktop label' }
    ])
  })
  it('shows only the saved value for an older Desktop, disabled with the update message', () => {
    expect(desktopOptions(undefined, 777)).toEqual(currentOnly(777))
    expect(modelOptions(undefined, 'saved')).toEqual([
      { value: 'saved', label: 'saved', disabled: true, reason: UPDATE_DESKTOP }
    ])
    expect(strategyOptions(undefined, 'saved')).toEqual(currentOnly('saved'))
  })
  it('uses strategy availability and Desktop reason', () => {
    expect(
      strategyOptions(
        [
          { value: 'same_as_chat', available: true, decision: [], grounding: [], reasoner: [] },
          {
            value: 'new',
            available: false,
            reasonIfNot: 'Desktop reason',
            decision: [],
            grounding: [],
            reasoner: []
          }
        ],
        'same_as_chat'
      )
    ).toEqual([
      { value: 'same_as_chat', label: 'Same as Chat', disabled: false },
      { value: 'new', label: 'new', disabled: true, reason: 'Desktop reason' }
    ])
    expect(IMAGE_SIZE_OPTIONS[0]).toEqual({ value: 256, label: '256 × 256' })
  })
})

it('disables role choices with Desktop strategy reason and falls back without a strategy', () => {
  expect(
    roleOptions(
      {
        value: 'same_as_chat',
        available: false,
        reasonIfNot: 'Desktop role unavailable',
        decision: [{ id: 'model', label: 'Model' }],
        grounding: [],
        reasoner: []
      },
      { role: 'decision', current: 'model' }
    )
  ).toEqual([
    { value: 'model', label: 'Model', disabled: true, reason: 'Desktop role unavailable' }
  ])
  expect(roleOptions(undefined, { role: 'grounding', current: 'saved' })).toEqual(
    currentOnly('saved')
  )
  expect(
    roleOptions(
      {
        value: 'same_as_chat',
        available: false,
        decision: [{ id: 'model', label: 'Model' }],
        grounding: [],
        reasoner: []
      },
      { role: 'decision', current: 'model' }
    )[0]?.disabled
  ).toBe(true)
})
