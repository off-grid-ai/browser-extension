import { describe, expect, it, vi } from 'vitest'
import { issueKeyAct } from './scribe-keys'

const props = (replacements: string[]) => ({
  issue: {
    id: '1',
    category: 'correctness' as const,
    original: 'teh',
    replacements,
    reason: 'Spelling'
  },
  onDismiss: vi.fn(),
  onPrevious: vi.fn(),
  onNext: vi.fn()
})

describe('keys on an open issue card', () => {
  it('Tab asks the card to accept, and never accepts behind its back', () => {
    const p = props(['the'])
    const request = vi.fn()
    issueKeyAct('accept', p, request)?.()
    expect(request).toHaveBeenCalledOnce()
  })

  it('Tab does nothing when there is no fix to take', () => {
    expect(issueKeyAct('accept', props([]), vi.fn())).toBeUndefined()
  })

  it('Esc dismisses and the arrows move between issues', () => {
    const p = props(['the'])
    expect(issueKeyAct('dismiss', p, vi.fn())).toBe(p.onDismiss)
    expect(issueKeyAct('previous', p, vi.fn())).toBe(p.onPrevious)
    expect(issueKeyAct('next', p, vi.fn())).toBe(p.onNext)
  })
})
