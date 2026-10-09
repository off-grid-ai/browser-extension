import { describe, expect, it } from 'vitest'
import { MAX_REPEATS, RepeatGuard } from './repeat-guard'

describe('RepeatGuard', () => {
  it('refuses the same action on an unchanged page, and stops after a few', () => {
    const g = new RepeatGuard()
    g.observe('page A')
    expect(g.refuse({ tool: 'click', id: 2 })).toBe(false)
    g.record({ tool: 'click', id: 2 })
    for (let i = 0; i < MAX_REPEATS; i++) {
      expect(g.stuck).toBe(false)
      expect(g.refuse({ tool: 'click', id: 2 })).toBe(true)
    }
    expect(g.stuck).toBe(true)
  })

  it('allows a different action, and the same one once the page changed', () => {
    const g = new RepeatGuard()
    g.observe('page A')
    g.record({ tool: 'click', id: 2 })
    expect(g.refuse({ tool: 'click', id: 3 })).toBe(false)
    g.observe('page A')
    expect(g.refuse({ tool: 'click', id: 2 })).toBe(true)
    g.observe('page B')
    expect(g.refuse({ tool: 'click', id: 2 })).toBe(false)
  })

  it('never refuses reading or scrolling', () => {
    const g = new RepeatGuard()
    for (const a of [{ tool: 'read_page' }, { tool: 'scroll', direction: 'down' }] as const) {
      g.record(a)
      expect(g.refuse(a)).toBe(false)
    }
  })

  it('refuses a repeated desktop task too', () => {
    const g = new RepeatGuard()
    const task = { tool: 'desktop', name: 'web_use', args: { goal: 'x' } } as const
    g.record(task)
    expect(g.refuse(task)).toBe(true)
  })
})
