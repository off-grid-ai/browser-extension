import { describe, expect, it } from 'vitest'
import { captureWhileFront, type CaptureGuardDeps } from './capture-guard'

function window_(over: Partial<CaptureGuardDeps> = {}) {
  let onSwitch: (() => void) | null = null
  let watching = false
  const deps: CaptureGuardDeps = {
    front: async () => true,
    capture: async () => 'data:image/jpeg;base64,task',
    watch: (changed) => {
      onSwitch = changed
      watching = true
      return () => {
        watching = false
      }
    },
    ...over
  }
  return { deps, switchTab: () => onSwitch?.(), watching: () => watching }
}

describe('captureWhileFront', () => {
  it("keeps the image when the task's tab stayed in front", async () => {
    const w = window_()
    expect(await captureWhileFront(w.deps)).toBe('data:image/jpeg;base64,task')
    expect(w.watching()).toBe(false)
  })

  it('throws the image away when the user switched tabs during the capture', async () => {
    const w = window_()
    w.deps.capture = async () => {
      // The user opens a private page while the browser takes the screenshot.
      w.switchTab()
      return 'data:image/jpeg;base64,private'
    }
    expect(await captureWhileFront(w.deps)).toBe('')
    expect(w.watching()).toBe(false)
  })

  it('takes nothing when the task tab is not in front', async () => {
    let captured = false
    const w = window_({
      front: async () => false,
      capture: async () => {
        captured = true
        return 'x'
      }
    })
    expect(await captureWhileFront(w.deps)).toBe('')
    expect(captured).toBe(false)
  })

  it('throws the image away when the task tab left the front by the end', async () => {
    let checks = 0
    const w = window_({ front: async () => ++checks === 1 })
    expect(await captureWhileFront(w.deps)).toBe('')
  })
})
