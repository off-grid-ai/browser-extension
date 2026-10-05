import { describe, expect, it } from 'vitest'
import {
  awaitDesktopTask,
  TASK_POLL_MS,
  TASK_WAIT_MS,
  type TaskWaitDeps
} from './desktop-task-wait'

function deps(states: Array<{ status: string; summary: string } | null>, abortAfter = Infinity) {
  let clock = 0
  let polls = 0
  const d: TaskWaitDeps = {
    latest: async () => {
      polls++
      return states.length > 1 ? (states.shift() ?? null) : (states[0] ?? null)
    },
    sleep: async (ms) => void (clock += ms),
    aborted: () => polls >= abortAfter,
    now: () => clock
  }
  return { d, polls: () => polls, clock: () => clock }
}

describe('awaitDesktopTask', () => {
  it('waits through not-started and running, then returns the result', async () => {
    // Found on a real run: the task verified 'Synthetic Outfitters' on the desktop, and the
    // browser's agent only ever saw 'Web Use started'.
    const h = deps([
      null,
      { status: 'running', summary: '' },
      { status: 'done', summary: "Main heading is 'Synthetic Outfitters'." }
    ])
    expect(await awaitDesktopTask(h.d, 'Web Use started.')).toBe(
      "The desktop task finished: Main heading is 'Synthetic Outfitters'."
    )
    expect(h.clock()).toBe(2 * TASK_POLL_MS)
  })

  it.each([
    ['failed', 'did not finish (failed)'],
    ['stopped', 'did not finish (stopped)'],
    ['waiting', 'waiting for the user']
  ])('reports a %s task', async (status, text) => {
    expect(await awaitDesktopTask(deps([{ status, summary: '' }]).d, 's')).toContain(text)
  })

  it('stops when the run is stopped, and gives up after the limit', async () => {
    const stopped = deps([{ status: 'running', summary: '' }], 2)
    expect(await awaitDesktopTask(stopped.d, 'Started.')).toMatch(/^Started\.\nStopped waiting/)
    const slow = deps([{ status: 'running', summary: '' }])
    expect(await awaitDesktopTask(slow.d, 'Started.')).toMatch(/after 30 minutes/)
    expect(slow.clock()).toBe(TASK_WAIT_MS)
  })
})
