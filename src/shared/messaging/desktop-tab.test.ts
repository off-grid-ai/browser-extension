import { describe, expect, it } from 'vitest'
import { desktopTabId } from './desktop-tab'

describe('Desktop tab access', () => {
  it.each(['chat', 'image', undefined] as const)('does not lend a tab in %s mode', (mode) => {
    expect(desktopTabId(mode, 42)).toBeUndefined()
  })

  it('lends the tab in agent mode', () => {
    expect(desktopTabId('agent', 42)).toBe(42)
  })

  it('does not invent a tab when agent mode has none', () => {
    expect(desktopTabId('agent')).toBeUndefined()
  })
})
