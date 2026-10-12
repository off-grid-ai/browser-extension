import { viewEffect } from '../chat/view-action'
import type { ChatRead } from '../bridge/chat'
import { parseDesktopEvent, type ChatEvent } from '../messaging/port'
import { taskTabReleaseDue, taskTabShowDue, type TaskStatus } from '../agent/task-view'

export const STOP_FAILURE =
  'Desktop did not confirm the stop. The reply may still be running in Desktop.'

export interface RunObserverDeps {
  read(runId: string, cursor: number): Promise<ChatRead>
  stop(runId: string): Promise<boolean>
  send(event: ChatEvent, runId: string): void
  wait(): Promise<unknown>
  bind(taskId: string): void
  release(): Promise<void>
  show(): Promise<void>
  frames(): readonly ChatEvent[]
  complete(): Promise<void>
  now(): number
}

/** Every abort ends observation. Only an explicit Stop asks Desktop to stop the run. */
export async function observeRun(
  snapshot: ChatRead,
  signal: AbortSignal,
  deps: RunObserverDeps
): Promise<void> {
  let stopResult: Promise<boolean> | undefined
  let wake!: () => void
  const aborted = new Promise<undefined>((resolve) => {
    wake = () => resolve(undefined)
  })
  const onAbort = () => {
    wake()
    if (viewEffect(signal.reason) === 'cancel') {
      stopResult = confirmStop(snapshot.runId, deps)
    }
  }
  signal.addEventListener('abort', onAbort, { once: true })
  if (signal.aborted) {
    onAbort()
  }
  const shown = { status: 'done' as TaskStatus, at: 0, released: false }
  let taskId: string | undefined
  let releasing: Promise<void> | undefined
  const release = (): Promise<void> => {
    if (!releasing) {
      shown.released = true
      // Latch before calling the shell: release itself can trigger an abort.
      releasing = Promise.resolve().then(() => deps.release())
    }
    return releasing
  }
  try {
    let current: ChatRead | undefined = snapshot
    while (current && !signal.aborted) {
      await Promise.race([relay(current.events, { signal, shown }, deps), aborted])
      if (signal.aborted) {
        break
      }
      if (!shown.released && taskTabShowDue(shown.status, shown.at, deps.now())) {
        shown.at = deps.now()
        await Promise.race([deps.show(), aborted])
        if (signal.aborted) {
          break
        }
      }
      for (const event of deps.frames()) {
        if (signal.aborted) {
          break
        }
        deps.send(event, snapshot.runId)
      }
      if (signal.aborted) {
        break
      }
      if (current.done) {
        await release()
        if (signal.aborted) {
          break
        }
        await deps.complete()
        break
      }
      await Promise.race([deps.wait(), aborted])
      if (signal.aborted) {
        break
      }
      current = await Promise.race([deps.read(snapshot.runId, current.cursor), aborted])
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
    if (await stopResult) {
      await release()
    }
  }

  async function relay(
    events: readonly unknown[],
    context: { signal: AbortSignal; shown: typeof shown },
    effects: RunObserverDeps
  ): Promise<void> {
    for (const raw of events) {
      if (context.signal.aborted) {
        return
      }
      const frame = raw as { type?: string; taskId?: string } | null
      if (frame?.type === 'taskLink' && typeof frame.taskId === 'string') {
        if (frame.taskId !== taskId) {
          taskId = frame.taskId
          context.shown.status = 'done'
          context.shown.at = 0
          context.shown.released = false
          releasing = undefined
        }
        effects.bind(frame.taskId)
      }
      const event = parseDesktopEvent(raw)
      if (event?.type === 'task') {
        context.shown.status = event.task.status
        if (taskTabReleaseDue(event.task.status)) {
          await release()
          if (context.signal.aborted) {
            return
          }
        }
      }
      if (event && !context.signal.aborted) {
        effects.send(event, snapshot.runId)
      }
    }
  }
}

async function confirmStop(runId: string, deps: RunObserverDeps): Promise<boolean> {
  const confirmed = await deps.stop(runId).catch(() => false)
  deps.send(
    confirmed
      ? { type: 'error', kind: 'aborted', message: 'Stopped.' }
      : { type: 'error', kind: 'desktop', message: STOP_FAILURE },
    runId
  )
  return confirmed
}
