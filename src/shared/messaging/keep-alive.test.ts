import { describe, expect, it } from 'vitest'
import { KEEP_ALIVE_MS, keepAliveWhile, type KeepAliveDeps } from './keep-alive'

function fakeTimers() {
  const live = new Set<() => void>()
  let interval = 0
  const deps: KeepAliveDeps = {
    tick: () => undefined,
    every: (ms, fn) => {
      interval = ms
      live.add(fn)
      return () => live.delete(fn)
    }
  }
  return { deps, live, interval: () => interval }
}

describe('keepAliveWhile', () => {
  it('ticks while the work runs and stops when it settles', async () => {
    // Reported: a long agent step ended in "The connection to Off Grid AI Desktop dropped".
    const t = fakeTimers()
    let during = 0
    const out = await keepAliveWhile(t.deps, async () => {
      during = t.live.size
      return 'done'
    })
    expect(out).toBe('done')
    expect(during).toBe(1)
    expect(t.interval()).toBe(KEEP_ALIVE_MS)
    expect(t.live.size).toBe(0)
  })

  it('stops ticking when the work fails too', async () => {
    const t = fakeTimers()
    await expect(
      keepAliveWhile(t.deps, async () => {
        throw new Error('x')
      })
    ).rejects.toThrow('x')
    expect(t.live.size).toBe(0)
  })
})
