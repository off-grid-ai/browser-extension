import { describe, expect, it } from 'vitest'
import { isPinned, PINNED_SLACK_PX } from './scroll-follow'

describe('isPinned', () => {
  it('follows at the bottom and just above it', () => {
    expect(isPinned({ scrollTop: 600, clientHeight: 400, scrollHeight: 1000 })).toBe(true)
    expect(
      isPinned({ scrollTop: 600 - PINNED_SLACK_PX, clientHeight: 400, scrollHeight: 1000 })
    ).toBe(true)
  })

  it('stops following once the reader scrolls up', () => {
    // Reported against the desktop's behavior: the panel jumped to the end on every token.
    expect(isPinned({ scrollTop: 100, clientHeight: 400, scrollHeight: 1000 })).toBe(false)
  })
})
