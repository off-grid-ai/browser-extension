// The heading over an answer's tool rows, worded as the desktop's (ChatToolRows): live work
// reads "Working"; settled work says how it ended. Pure.

export type WorkState = 'working' | 'stopped' | 'failed' | 'done'

export const WORK_LABEL: Record<WorkState, string> = {
  working: 'Working',
  stopped: 'Work stopped',
  failed: 'Work failed',
  done: 'Work done'
}

/** A step that failed on the way does not fail the work: the agent may have recovered. */
export function workState(turn: {
  readonly streaming?: boolean
  readonly stopped?: boolean
  readonly error?: string
}): WorkState {
  if (turn.streaming) {
    return 'working'
  }
  if (turn.stopped) {
    return 'stopped'
  }
  return turn.error ? 'failed' : 'done'
}
