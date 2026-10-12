import { expect, it } from 'vitest'
import { leaveRun, runDetached, viewEffect, type ViewAction } from './view-action'

it.each<ViewAction>(['stop', 'new-chat', 'switch-chat', 'close-panel', 'close-tab'])(
  '%s only cancels if it is explicit Stop',
  (action) => {
    expect(viewEffect(action)).toBe(action === 'stop' ? 'cancel' : 'detach')
    const controller = new AbortController()
    expect(runDetached(controller.signal)).toBe(false)
    leaveRun(controller, action)
    expect(controller.signal.aborted).toBe(true)
    expect(controller.signal.reason).toBe(action)
    expect(runDetached(controller.signal)).toBe(action !== 'stop')
    leaveRun(undefined, action)
  }
)

it('an unmarked abort only detaches', () => {
  expect(viewEffect(undefined)).toBe('detach')
  expect(viewEffect(new Error('Disconnected'))).toBe('detach')
})
