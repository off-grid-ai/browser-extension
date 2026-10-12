// Pure queue policy. A failed or stopped turn needs a user action before draining.

export type QueueHold = 'failure' | 'stop' | undefined
export type QueueSignal =
  'send' | 'done' | 'error' | 'disconnected' | 'unreachable' | 'resume' | 'stop'

export function queueHoldAfter(hold: QueueHold, signal: QueueSignal): QueueHold {
  switch (signal) {
    case 'done':
    case 'resume':
      return undefined
    case 'stop':
      return 'stop'
    case 'error':
    case 'disconnected':
    case 'unreachable':
      return 'failure'
    default:
      return hold
  }
}

/** A queued message, as far as draining it is concerned. */
interface QueuedTurn {
  readonly text?: string
  readonly now?: boolean
}

/** Send now stops the reply so its message can go: a stop holds the rest, never that one. */
export function canDrainQueue(
  chat: { busy: boolean; queueHold?: QueueHold; queue: readonly QueuedTurn[] },
  ready: boolean,
  sending: boolean
): boolean {
  const held =
    chat.queueHold === 'failure' ||
    (chat.queueHold === 'stop' && !chat.queue.some((queued) => queued.now))
  return ready && !sending && !chat.busy && !held && chat.queue.length > 0
}

export function queueHoldAfterDone(
  hold: QueueHold,
  busy: boolean,
  newSend: boolean | undefined
): QueueHold {
  return busy && newSend ? queueHoldAfter(hold, 'done') : hold
}

export function queueNeedsAction(chat: {
  queueHold?: QueueHold
  queue: readonly unknown[]
}): boolean {
  return chat.queueHold === 'failure' && chat.queue.length > 0
}

export function withQueueSignal<T extends { queueHold?: QueueHold }>(
  state: T,
  signal: QueueSignal
) {
  return { ...state, queueHold: queueHoldAfter(state.queueHold, signal), queueNewSend: false }
}
