import { describe, expect, it } from 'vitest'
import { isTaskChild, followChildTab } from './child-tab'

describe('child-tab policy', () => {
  it('follows a child of a current task tab', () => {
    expect(isTaskChild({ openerTabId: 7 }, new Set([7]), true)).toBe(true)
  })

  it.each([{}, { openerTabId: 8 }])('ignores an unrelated tab: %j', (tab) => {
    expect(isTaskChild(tab, new Set([7]), true)).toBe(false)
  })

  it('ignores children when no task is running', () => {
    expect(isTaskChild({ openerTabId: 7 }, new Set([7]), false)).toBe(false)
    expect(isTaskChild({ openerTabId: 7 }, new Set(), true)).toBe(false)
  })

  it('does not register a tab without a live socket', async () => {
    const registered: number[] = []
    await followChildTab(
      { id: 8, openerTabId: 7 },
      { socket: null, register: async (id) => void registered.push(id) }
    )
    expect(registered).toEqual([])
  })
})
