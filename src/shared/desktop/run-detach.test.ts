import { expect, it, vi } from 'vitest'
import { leaveRun, type ViewAction } from '../chat/view-action'
import { observeRun, type RunObserverDeps } from './run-observer'
import type { ChatRead } from '../bridge/chat'

it.each<ViewAction | undefined>(['new-chat', 'switch-chat', 'close-panel', 'close-tab', undefined])(
  '%s exits a pending observer without a Desktop stop or terminal cleanup, then resumes',
  async (action) => {
    const snapshot: ChatRead = {
      runId: 'run',
      conversationId: 'chat',
      cursor: 0,
      events: [],
      done: false
    }
    let reading!: () => void
    const started = new Promise<void>((resolve) => {
      reading = resolve
    })
    let finish!: (read: ChatRead) => void
    const pending = new Promise<ChatRead>((resolve) => {
      finish = resolve
    })
    const deps: RunObserverDeps = {
      read: vi.fn(() => {
        reading()
        return pending
      }),
      stop: vi.fn(async () => true),
      send: vi.fn(),
      wait: async () => undefined,
      bind: vi.fn(),
      release: vi.fn(async () => undefined),
      show: vi.fn(async () => undefined),
      frames: () => [],
      complete: vi.fn(async () => undefined),
      now: () => 0
    }
    const controller = new AbortController()
    const observing = observeRun(snapshot, controller.signal, deps)
    await started
    if (action) {
      leaveRun(controller, action)
    } else {
      controller.abort()
    }
    await observing
    const done: ChatRead = { ...snapshot, done: true, events: [{ type: 'done' }] }
    finish(done)
    await Promise.resolve()
    expect(deps.stop).not.toHaveBeenCalled()
    expect(deps.send).not.toHaveBeenCalled()
    expect(deps.release).not.toHaveBeenCalled()
    expect(deps.complete).not.toHaveBeenCalled()
    await observeRun(done, new AbortController().signal, deps)
    expect(deps.send).toHaveBeenCalledWith({ type: 'done' }, 'run')
    expect(deps.complete).toHaveBeenCalledOnce()
  }
)

it('a view detached before observation starts never sends a Desktop stop', async () => {
  const controller = new AbortController()
  leaveRun(controller, 'close-panel')
  const deps = { stop: vi.fn(), send: vi.fn() } as unknown as RunObserverDeps
  await observeRun(
    { runId: 'run', conversationId: 'chat', cursor: 0, done: false, events: [] },
    controller.signal,
    deps
  )
  expect(deps.stop).not.toHaveBeenCalled()
  expect(deps.send).not.toHaveBeenCalled()
})
