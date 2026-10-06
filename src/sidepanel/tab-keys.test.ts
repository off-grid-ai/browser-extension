import { describe, expect, it } from 'vitest'
import { nextTabIndex } from './tab-keys'

describe('nextTabIndex', () => {
  it('steps right and left, wrapping at either end', () => {
    expect(nextTabIndex('ArrowRight', 0, 3)).toBe(1)
    expect(nextTabIndex('ArrowRight', 2, 3)).toBe(0)
    expect(nextTabIndex('ArrowLeft', 1, 3)).toBe(0)
    expect(nextTabIndex('ArrowLeft', 0, 3)).toBe(2)
  })

  it('jumps to the first and last tab on Home and End', () => {
    expect(nextTabIndex('Home', 2, 4)).toBe(0)
    expect(nextTabIndex('End', 0, 4)).toBe(3)
  })

  it('ignores every other key, so Tab and Enter keep their usual job', () => {
    for (const key of ['Tab', 'Enter', ' ', 'ArrowUp', 'ArrowDown', 'a']) {
      expect(nextTabIndex(key, 1, 3)).toBeNull()
    }
  })

  it('moves nowhere when there are no tabs', () => {
    expect(nextTabIndex('ArrowRight', 0, 0)).toBeNull()
  })
})
