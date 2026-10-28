import { describe, expect, it } from 'vitest'
import { chatTabFor, withTaskTab, withoutTab, shouldGroupTaskTab, takeoverTab } from './task-tabs'

describe('task tabs', () => {
  it('shows the chat a task tab belongs to, and any other tab as itself', () => {
    const tabs = withTaskTab({}, 12, 7)
    expect(chatTabFor(tabs, 12)).toBe(7)
    expect(chatTabFor(tabs, 7)).toBe(7)
    expect(chatTabFor(undefined, 3)).toBe(3)
    expect(chatTabFor({ '4': 'x' }, 4)).toBe(4)
  })

  it('forgets a task tab, or every task of a chat, once closed', () => {
    const tabs = withTaskTab(withTaskTab({}, 12, 7), 13, 8)
    expect(withoutTab(tabs, 12)).toEqual({ '13': 8 })
    expect(withoutTab(tabs, 8)).toEqual({ '12': 7 })
  })
})

it.each([
  ['created', true],
  ['adopted', false],
  ['child', true]
] as const)('groups %s task tabs: %s', (kind, grouped) => {
  expect(shouldGroupTaskTab(kind)).toBe(grouped)
})

describe('takeoverTab', () => {
  it("brings forward the newest tab the chat's task opened", () => {
    const tabs = withTaskTab(withTaskTab(withTaskTab({}, 41, 7), 52, 7), 60, 9)
    expect(takeoverTab(tabs, 7)).toBe(52)
    expect(takeoverTab(tabs, 9)).toBe(60)
  })

  it("is the chat's own tab when the task works there, or nothing is recorded", () => {
    expect(takeoverTab(withTaskTab({}, 7, 7), 7)).toBe(7)
    expect(takeoverTab({ '41': 3 }, 7)).toBe(7)
    expect(takeoverTab(null, 7)).toBe(7)
    expect(takeoverTab({ x: 7 }, 7)).toBe(7)
  })
})
