import { describe, expect, it, vi } from 'vitest'
import { observeRun, STOP_FAILURE, type RunObserverDeps } from './run-observer'
import { TASK_TAB_SHOW_MS } from '../agent/task-view'
import type { ChatRead } from '../bridge/chat'
import { initialState, reduce } from '../../sidepanel/chat-state'

const delta = (content: string) => ({ type: 'delta' as const, content, reasoning: '' })
const snapshot = (runId = 'first-run'): ChatRead => ({
  runId,
  conversationId: 'conversation',
  cursor: 1,
  done: false,
  events: []
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
function harness(over: Partial<RunObserverDeps> = {}) {
  const deps: RunObserverDeps = {
    read: vi.fn(async () => ({
      ...snapshot(),
      done: true,
      events: [delta('reply'), { type: 'done' }]
    })),
    stop: vi.fn(async () => true),
    send: vi.fn(),
    wait: vi.fn(async () => undefined),
    bind: vi.fn(),
    release: vi.fn(async () => undefined),
    show: vi.fn(async () => undefined),
    frames: vi.fn(() => []),
    complete: vi.fn(async () => undefined),
    now: () => 0,
    ...over
  }
  return deps
}

describe('Desktop run observer', () => {
  it('preserves normal completion and run tags', async () => {
    const deps = harness()
    await observeRun(snapshot(), new AbortController().signal, deps)
    expect(deps.send).toHaveBeenCalledWith(delta('reply'), 'first-run')
    expect(deps.send).toHaveBeenCalledWith({ type: 'done' }, 'first-run')
    expect(deps.complete).toHaveBeenCalledOnce()
    expect(deps.stop).not.toHaveBeenCalled()
  })

  it('forwards no snapshot events when already aborted', async () => {
    const controller = new AbortController()
    controller.abort('stop')
    const deps = harness()
    await observeRun({ ...snapshot(), events: [delta('late')] }, controller.signal, deps)
    expect(deps.read).not.toHaveBeenCalled()
    expect(deps.send).toHaveBeenCalledExactlyOnceWith(
      { type: 'error', kind: 'aborted', message: 'Stopped.' },
      'first-run'
    )
  })

  it('exits while a read is pending and drops its late events', async () => {
    const pending = deferred<ChatRead>()
    const reading = deferred<void>()
    const controller = new AbortController()
    const deps = harness({
      read: () => {
        reading.resolve()
        return pending.promise
      }
    })
    const running = observeRun(snapshot(), controller.signal, deps)
    await reading.promise
    controller.abort('stop')
    await running
    pending.resolve({ ...snapshot(), events: [delta('late'), { type: 'done' }], done: true })
    await Promise.resolve()
    expect(deps.send).toHaveBeenCalledTimes(1)
    expect(deps.complete).not.toHaveBeenCalled()
  })

  it('does not deliver the first run to a second run on the same port', async () => {
    const pending = deferred<ChatRead>()
    const reading = deferred<void>()
    const first = new AbortController()
    let state = { ...reduce(initialState, { type: 'send', prompt: 'first' }), runId: 'first-run' }
    const send: RunObserverDeps['send'] = (event, runId) => {
      state = reduce(state, { type: 'event', event, runId }) as typeof state
    }
    const one = observeRun(
      snapshot(),
      first.signal,
      harness({
        send,
        read: () => {
          reading.resolve()
          return pending.promise
        }
      })
    )
    await reading.promise
    state = { ...reduce(initialState, { type: 'send', prompt: 'second' }), runId: 'second-run' }
    first.abort('stop')
    await observeRun(
      { ...snapshot('second-run'), done: true, events: [delta('new reply'), { type: 'done' }] },
      new AbortController().signal,
      harness({ send })
    )
    pending.resolve({
      ...snapshot(),
      done: true,
      events: [delta('old reply'), { type: 'error', kind: 'aborted', message: 'Stopped.' }]
    })
    await one
    expect(state.messages.at(-1)).toMatchObject({ content: 'new reply', streaming: false })
    expect(state.messages.at(-1)?.stopped).toBeUndefined()
  })

  it.each(['rejected', 'unknown'])('shows a %s stop failure and awaits it', async (failure) => {
    const result = deferred<boolean>()
    const controller = new AbortController()
    const deps = harness({
      wait: () => new Promise(() => undefined),
      stop:
        failure === 'rejected'
          ? async () => {
              throw new Error('offline')
            }
          : () => result.promise
    })
    const running = observeRun(snapshot(), controller.signal, deps)
    controller.abort('stop')
    expect(deps.send).not.toHaveBeenCalled()
    result.resolve(false)
    await running
    expect(deps.release).not.toHaveBeenCalled()
    expect(deps.send).toHaveBeenCalledExactlyOnceWith(
      { type: 'error', kind: 'desktop', message: STOP_FAILURE },
      'first-run'
    )
  })

  it('checks abort between sends in one event page', async () => {
    const controller = new AbortController()
    const send = vi.fn((event) => {
      if (event.type === 'delta') controller.abort('stop')
    })
    await observeRun(
      { ...snapshot(), events: [delta('first'), delta('late')] },
      controller.signal,
      harness({ send })
    )
    expect(send).toHaveBeenCalledTimes(2)
    expect(send).not.toHaveBeenCalledWith(delta('late'), 'first-run')
  })

  it('checks abort after task release and does not send the task', async () => {
    const controller = new AbortController()
    const deps = harness({
      release: async () => {
        controller.abort('stop')
      }
    })
    await observeRun(
      {
        ...snapshot(),
        events: [
          { type: 'taskLink', taskId: 'task-id' },
          { type: 'task', task: { id: 'task-id', status: 'done' } }
        ]
      },
      controller.signal,
      deps
    )
    expect(deps.bind).toHaveBeenCalledWith('task-id')
    expect(deps.send).toHaveBeenCalledTimes(1)
  })

  it('releases a shown task once after abort and delayed stop confirmation', async () => {
    const pending = deferred<ChatRead>()
    const reading = deferred<void>()
    const confirmed = deferred<boolean>()
    const controller = new AbortController()
    const deps = harness({
      now: () => TASK_TAB_SHOW_MS,
      stop: () => confirmed.promise,
      read: () => {
        reading.resolve()
        return pending.promise
      }
    })
    const run = observeRun(
      { ...snapshot(), events: [{ type: 'task', task: { status: 'running' } }] },
      controller.signal,
      deps
    )
    await reading.promise
    expect(deps.show).toHaveBeenCalledOnce()
    controller.abort('stop')
    await Promise.resolve()
    expect(deps.release).not.toHaveBeenCalled()
    const sent = vi.mocked(deps.send).mock.calls.length
    pending.resolve({
      ...snapshot(),
      done: true,
      events: [{ type: 'task', task: { status: 'stopped' } }, delta('late')]
    })
    confirmed.resolve(true)
    await run
    expect(deps.release).toHaveBeenCalledOnce()
    expect(deps.send).toHaveBeenCalledTimes(sent + 1)
    expect(deps.send).toHaveBeenLastCalledWith(
      { type: 'error', kind: 'aborted', message: 'Stopped.' },
      'first-run'
    )
    expect(deps.complete).not.toHaveBeenCalled()
  })

  it('awaits a terminal release without releasing twice when abort follows', async () => {
    const releasing = deferred<void>()
    const released = deferred<void>()
    const controller = new AbortController()
    const deps = harness({
      release: vi.fn(() => {
        released.resolve()
        return releasing.promise
      })
    })
    const run = observeRun(
      { ...snapshot(), events: [{ type: 'task', task: { status: 'stopped' } }] },
      controller.signal,
      deps
    )
    await released.promise
    controller.abort('stop')
    releasing.resolve()
    await run
    expect(deps.release).toHaveBeenCalledOnce()
    expect(deps.send).toHaveBeenCalledExactlyOnceWith(
      { type: 'error', kind: 'aborted', message: 'Stopped.' },
      'first-run'
    )
  })

  it.each(['done', 'failed', 'stopped'])(
    'releases repeated %s task events once',
    async (status) => {
      const terminal = { type: 'task', task: { status } }
      const deps = harness()
      await observeRun(
        {
          ...snapshot(),
          done: true,
          events: [
            { type: 'taskLink', taskId: 'task-id' },
            terminal,
            { type: 'taskLink', taskId: 'task-id' },
            terminal
          ]
        },
        new AbortController().signal,
        deps
      )
      expect(deps.release).toHaveBeenCalledOnce()
      expect(deps.complete).toHaveBeenCalledOnce()
    }
  )

  it('shows and releases each of two tasks in one run', async () => {
    let bound: string | undefined
    const shown: string[] = []
    const released: string[] = []
    const read = vi
      .fn<RunObserverDeps['read']>()
      .mockResolvedValueOnce({
        ...snapshot(),
        events: [
          { type: 'task', task: { status: 'done' } },
          { type: 'taskLink', taskId: 'B' },
          { type: 'task', task: { status: 'running' } }
        ]
      })
      .mockResolvedValueOnce({
        ...snapshot(),
        done: true,
        events: [{ type: 'task', task: { status: 'done' } }]
      })
    const deps = harness({
      read,
      now: () => TASK_TAB_SHOW_MS,
      bind: (id) => {
        bound = id
      },
      show: vi.fn(async () => {
        shown.push(bound!)
      }),
      release: vi.fn(async () => {
        released.push(bound!)
      })
    })
    await observeRun(
      {
        ...snapshot(),
        events: [
          { type: 'taskLink', taskId: 'A' },
          { type: 'task', task: { status: 'running' } }
        ]
      },
      new AbortController().signal,
      deps
    )
    expect(shown).toEqual(['A', 'B'])
    expect(deps.show).toHaveBeenCalledTimes(2)
    expect(released).toEqual(['A', 'B'])
    expect(deps.release).toHaveBeenCalledTimes(2)
    expect(deps.complete).toHaveBeenCalledOnce()
  })

  it('releases only the current task after abort and confirmed stop', async () => {
    const controller = new AbortController()
    const confirmed = deferred<boolean>()
    const reading = deferred<void>()
    let bound: string | undefined
    const released: string[] = []
    const deps = harness({
      now: () => TASK_TAB_SHOW_MS,
      bind: (id) => {
        bound = id
      },
      stop: () => confirmed.promise,
      release: vi.fn(async () => {
        released.push(bound!)
      }),
      read: () => {
        reading.resolve()
        return new Promise(() => undefined)
      }
    })
    const run = observeRun(
      {
        ...snapshot(),
        events: [
          { type: 'taskLink', taskId: 'A' },
          { type: 'task', task: { status: 'done' } },
          { type: 'taskLink', taskId: 'B' },
          { type: 'task', task: { status: 'running' } }
        ]
      },
      controller.signal,
      deps
    )
    await reading.promise
    expect(bound).toBe('B')
    expect(deps.show).toHaveBeenCalledOnce()
    controller.abort('stop')
    await Promise.resolve()
    expect(released).toEqual(['A'])
    confirmed.resolve(true)
    await run
    expect(released).toEqual(['A', 'B'])
    expect(deps.release).toHaveBeenCalledTimes(2)
    expect(deps.complete).not.toHaveBeenCalled()
  })

  it('releases a completed read even without a terminal task event', async () => {
    const deps = harness()
    await observeRun(
      { ...snapshot(), done: true, events: [{ type: 'task', task: { status: 'running' } }] },
      new AbortController().signal,
      deps
    )
    expect(deps.release).toHaveBeenCalledOnce()
    expect(deps.complete).toHaveBeenCalledOnce()
  })

  it('drops events for a stale run in the reducer', () => {
    const state = { ...reduce(initialState, { type: 'send', prompt: 'new' }), runId: 'new-run' }
    for (const event of [
      delta('old'),
      { type: 'done' } as const,
      { type: 'identity', conversationId: 'old-chat' } as const
    ]) {
      expect(reduce(state, { type: 'event', event, runId: 'old-run' })).toBe(state)
    }
  })
})

describe('task and frame abort boundaries', () => {
  const task = (status: 'running' | 'done') => ({ type: 'task', task: { status } })
  it('shows an active task, forwards frames, then releases a terminal task', async () => {
    const deps = harness({
      now: () => TASK_TAB_SHOW_MS,
      frames: () => [delta('frame')],
      read: async () => ({ ...snapshot(), done: true, events: [task('done'), null] })
    })
    await observeRun(
      { ...snapshot(), events: [task('running')] },
      new AbortController().signal,
      deps
    )
    expect(deps.show).toHaveBeenCalledOnce()
    expect(deps.release).toHaveBeenCalledOnce()
    expect(deps.send).toHaveBeenCalledWith(delta('frame'), 'first-run')
  })
  it('does not forward frames after an abort during show', async () => {
    const controller = new AbortController()
    const deps = harness({
      now: () => TASK_TAB_SHOW_MS,
      show: async () => {
        controller.abort('stop')
      },
      frames: vi.fn(() => [delta('late')])
    })
    await observeRun({ ...snapshot(), events: [task('running')] }, controller.signal, deps)
    expect(deps.frames).not.toHaveBeenCalled()
    expect(deps.read).not.toHaveBeenCalled()
  })
  it('checks abort before each frame and before reading', async () => {
    const controller = new AbortController()
    const send = vi.fn(() => controller.abort('stop'))
    const deps = harness({ frames: () => [delta('first'), delta('late')], send })
    await observeRun(snapshot(), controller.signal, deps)
    expect(send).not.toHaveBeenCalledWith(delta('late'), 'first-run')
    expect(deps.read).not.toHaveBeenCalled()
  })
  it('exits during the poll delay without starting another read', async () => {
    const waiting = deferred<void>()
    const controller = new AbortController()
    const deps = harness({
      wait: () => {
        waiting.resolve()
        return new Promise(() => undefined)
      }
    })
    const run = observeRun(snapshot(), controller.signal, deps)
    await waiting.promise
    controller.abort('stop')
    await run
    expect(deps.read).not.toHaveBeenCalled()
  })
  it('propagates a read failure without reporting completion', async () => {
    const deps = harness({
      read: async () => {
        throw new Error('read failed')
      }
    })
    await expect(observeRun(snapshot(), new AbortController().signal, deps)).rejects.toThrow(
      'read failed'
    )
    expect(deps.complete).not.toHaveBeenCalled()
    expect(deps.stop).not.toHaveBeenCalled()
  })
})
