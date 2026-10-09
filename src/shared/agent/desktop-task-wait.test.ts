import { describe, expect, it } from 'vitest'
import { runAgent } from './run'
import {
  awaitDesktopTask,
  runDesktopTool,
  type DesktopToolDeps,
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

// A fake desktop at the bridge boundary: tools.run, tasks.latest and tasks.stop.
function fakeDesktop(opts: { taskId?: string; stopWhileAccepting?: () => void } = {}) {
  const stopped: string[] = []
  let clock = 0
  let abort = false
  const deps: DesktopToolDeps = {
    runTool: async () => {
      opts.stopWhileAccepting?.()
      return {
        ok: true,
        output: 'Computer Use started.',
        ...(opts.taskId ? { taskId: opts.taskId } : {})
      }
    },
    latest: async (_since, taskId) => ({
      taskId: taskId ?? 'task-other',
      status: stopped.length ? 'stopped' : 'running',
      summary: ''
    }),
    stop: async (taskId) => {
      stopped.push(taskId)
      return true
    },
    sleep: async (ms) => void (clock += ms),
    aborted: () => abort,
    now: () => clock
  }
  return { deps, stopped, stop: () => (abort = true) }
}

describe('runDesktopTool', () => {
  it('stops the exact desktop task when the run is stopped while it runs', async () => {
    const desk = fakeDesktop({ taskId: 'task-synthetic-1' })
    const sleep = desk.deps.sleep
    let slept = 0
    desk.deps.sleep = async (ms) => {
      if (++slept === 2) desk.stop()
      return sleep(ms)
    }
    const out = await runDesktopTool(desk.deps, 'computer_use', { task: 'Open Notes' })
    expect(desk.stopped).toEqual(['task-synthetic-1'])
    expect(out.output).toMatch(/stopped/i)
    expect(out.output).not.toMatch(/may still be running/)
  })

  it('stops the task at once when Stop came while the desktop was accepting it', async () => {
    const desk = fakeDesktop({ taskId: 'task-synthetic-2', stopWhileAccepting: () => desk.stop() })
    const out = await runDesktopTool(desk.deps, 'web_use', { goal: 'Read the heading' })
    expect(desk.stopped).toEqual(['task-synthetic-2'])
    expect(out.output).toMatch(/stopped/i)
  })

  it('never stops a task it cannot identify as its own (an older desktop gives no id)', async () => {
    const desk = fakeDesktop({ stopWhileAccepting: () => desk.stop() })
    const out = await runDesktopTool(desk.deps, 'computer_use', { task: 'Open Notes' })
    expect(desk.stopped).toEqual([])
    expect(out.output).toMatch(/may still be running/)
  })

  it('in a run: Stop during computer_use calls tasks.stop with its id and ends as stopped', async () => {
    const desk = fakeDesktop({ taskId: 'task-synthetic-3' })
    const sleep = desk.deps.sleep
    desk.deps.sleep = async (ms) => {
      desk.stop()
      return sleep(ms)
    }
    const result = await runAgent(
      {
        desktopTools: new Set(['computer_use']),
        complete: async () => ({
          ok: true,
          value: {
            content: '',
            toolCalls: [
              { id: 'c1', name: 'computer_use', arguments: JSON.stringify({ task: 'Open Notes' }) }
            ]
          }
        }),
        run: async (a) =>
          a.tool === 'desktop'
            ? runDesktopTool(desk.deps, a.name, a.args)
            : { ok: false, output: 'unexpected' },
        step: () => undefined,
        aborted: desk.deps.aborted,
        now: desk.deps.now
      },
      { task: 'Open Notes on my computer', history: [] }
    )
    expect(desk.stopped).toEqual(['task-synthetic-3'])
    expect(result).toEqual({ ok: false, kind: 'aborted', message: 'Stopped.' })
  })
})
