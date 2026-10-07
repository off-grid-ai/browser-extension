import { describe, expect, it } from 'vitest'
import type { DesktopTaskState } from '../desktop/link'
import {
  canHandOff,
  handoffResult,
  taskViewOf,
  routeAgent,
  runHandoff,
  type HandoffDeps
} from './handoff'
import type { TaskFrame, TaskView } from './task-view'

const state = (over: Partial<DesktopTaskState> = {}): DesktopTaskState => ({
  taskId: 't1',
  status: 'running',
  summary: '',
  plan: ['Open the shop', 'Search for boots', 'Report the first result'],
  phase: 1,
  steps: ['opened the shop'],
  action: 'Typing boots',
  ...over
})

describe('canHandOff', () => {
  it('hands the task to a paired desktop that offers web_use', () => {
    expect(canHandOff({ paired: true, tools: [{ name: 'calendar' }, { name: 'web_use' }] })).toBe(
      true
    )
  })
  it('keeps it in the panel without one (unpaired, or Free: no web_use)', () => {
    expect(canHandOff({ paired: false, tools: [{ name: 'web_use' }] })).toBe(false)
    expect(canHandOff({ paired: true, tools: [{ name: 'calendar' }] })).toBe(false)
  })
})

describe('routeAgent', () => {
  const pro = [{ name: 'web_use' }]
  it('hands a task with a tab to a paired Pro desktop', () => {
    expect(routeAgent({ paired: true, tools: pro, tab: true })).toEqual({ desktop: true })
  })
  it('says why it runs in the browser instead', () => {
    expect(routeAgent({ paired: false, tools: pro, tab: true })).toEqual({
      desktop: false,
      why: 'Off Grid AI Desktop is not paired.'
    })
    expect(routeAgent({ paired: true, tools: [], tab: true })).toEqual({
      desktop: false,
      why: 'Web tasks in Off Grid AI Desktop need Pro.'
    })
    expect(routeAgent({ paired: true, tools: pro, tab: false })).toEqual({
      desktop: false,
      why: 'There is no tab to work in.'
    })
  })
})

describe('taskViewOf', () => {
  it('shows the goal, what it is doing and the steps, never the plan', () => {
    const view = taskViewOf(state(), 'find boots')
    expect(view).toEqual({
      goal: 'find boots',
      status: 'running',
      action: 'Typing boots',
      steps: ['opened the shop']
    })
    expect(JSON.stringify(view)).not.toContain('Search for boots')
  })

  it('is running with no action before the desktop reports the task', () => {
    expect(taskViewOf(null, 'x')).toEqual({ goal: 'x', status: 'running', action: '', steps: [] })
  })

  it('falls back to the last step for the action, and drops it once settled', () => {
    expect(taskViewOf(state({ action: '' }), 'x').action).toBe('opened the shop')
    expect(taskViewOf(state({ status: 'done' }), 'x').action).toBe('')
  })

  it('reads an unknown status as running', () => {
    expect(taskViewOf(state({ status: 'queued' }), 'x').status).toBe('running')
  })
})

describe('handoffResult', () => {
  it("answers with the desktop's summary", () => {
    expect(handoffResult(state({ status: 'done', summary: 'Trail boots.' }))).toEqual({
      ok: true,
      answer: 'Trail boots.'
    })
  })
  it('says when the desktop needs the user', () => {
    expect(handoffResult(state({ status: 'waiting', summary: 'Sign in.' }))).toMatchObject({
      ok: true,
      answer: 'Off Grid AI Desktop needs you to continue this task. Sign in.'
    })
  })
  it('reports a stop as stopped and a failure as the reason', () => {
    expect(handoffResult(state({ status: 'stopped' }))).toMatchObject({ kind: 'aborted' })
    expect(handoffResult(state({ status: 'failed', summary: 'No results.' }))).toEqual({
      ok: false,
      kind: 'desktop',
      message: 'No results.'
    })
  })
})

/** A desktop that walks through `states`, one per poll. */
function fakeDesktop(states: Array<DesktopTaskState | null>, over: Partial<HandoffDeps> = {}) {
  const views: TaskView[] = []
  const shown: TaskFrame[] = []
  const pending: TaskFrame[] = []
  const stopped: string[] = []
  let t = 1_000_000
  let i = 0
  const deps: HandoffDeps = {
    start: async () => ({ ok: true, output: 'started' }),
    latest: async () => states[Math.min(i++, states.length - 1)] ?? null,
    stop: async (id) => {
      stopped.push(id)
      return true
    },
    task: (v) => views.push(v),
    frames: () => pending.splice(0),
    frame: (f) => shown.push(f),
    sleep: async (ms) => void (t += ms),
    aborted: () => false,
    now: () => t,
    ...over
  }
  return { deps, views, shown, pending, stopped }
}

describe('runHandoff', () => {
  it("follows the desktop's task to its end and answers with its summary", async () => {
    const d = fakeDesktop([
      null,
      state({ plan: [], phase: -1 }),
      state(),
      state(),
      state({ status: 'done', summary: 'Trail boots is first.' })
    ])
    expect(await runHandoff(d.deps, 'find boots')).toEqual({
      ok: true,
      answer: 'Trail boots is first.'
    })
    // The view is sent when it changes, not on every poll.
    expect(d.views.map((v) => v.status)).toEqual(['running', 'running', 'done'])
    expect(d.views.at(-1)).toMatchObject({ goal: 'find boots', action: '' })
  })

  it("follows only the task it started, never another chat's in the same browser", async () => {
    // Review finding: two chats polled "the latest task" and could show each other's result.
    const d = fakeDesktop(
      [
        state({ taskId: 'other', status: 'done', summary: 'Not this one.' }),
        state({ taskId: 'mine' }),
        state({ taskId: 'mine', status: 'done', summary: 'Mine is done.' })
      ],
      { start: async () => ({ ok: true, output: 'started', taskId: 'mine' }) }
    )
    expect(await runHandoff(d.deps, 'find boots')).toEqual({ ok: true, answer: 'Mine is done.' })
  })

  it('stops the task it started even when Stop comes before any progress', async () => {
    // Review finding: an early Stop said "Stopped" and left the desktop task running.
    const d = fakeDesktop([null], {
      start: async () => ({ ok: true, output: 'started', taskId: 'early' }),
      aborted: () => true
    })
    expect(await runHandoff(d.deps, 'x')).toMatchObject({ ok: false, kind: 'aborted' })
    expect(d.stopped).toEqual(['early'])
  })

  it('asks the desktop for its own task by id', async () => {
    const asked: Array<string | undefined> = []
    const d = fakeDesktop([], {
      start: async () => ({ ok: true, output: 'started', taskId: 'mine' }),
      latest: async (_since, taskId) => {
        asked.push(taskId)
        return state({ taskId: 'mine', status: 'done', summary: 'Done.' })
      }
    })
    await runHandoff(d.deps, 'x')
    expect(asked).toEqual(['mine'])
  })

  it('says why when the desktop will not start it', async () => {
    const d = fakeDesktop([], { start: async () => ({ ok: false, output: 'Needs Pro.' }) })
    expect(await runHandoff(d.deps, 'x')).toEqual({
      ok: false,
      kind: 'desktop',
      message: 'Needs Pro.'
    })
    expect(d.views.at(-1)?.status).toBe('failed')
  })

  it('passes on each step screen once, in order', async () => {
    const frame = (label: string): TaskFrame => ({ image: 'data:image/jpeg;base64,AA==', label })
    const d = fakeDesktop([state(), state({ status: 'done' })])
    d.pending.push(frame('Clicked Search'), frame('Typed "boots" into Search'))
    await runHandoff(d.deps, 'x')
    expect(d.shown.map((f) => f.label)).toEqual(['Clicked Search', 'Typed "boots" into Search'])
  })

  it("stops the desktop's task when the user stops the run", async () => {
    let polls = 0
    const d = fakeDesktop([state()], { aborted: () => polls++ > 1 })
    expect(await runHandoff(d.deps, 'x')).toMatchObject({ ok: false, kind: 'aborted' })
    expect(d.stopped).toEqual(['t1'])
    expect(d.views.at(-1)).toMatchObject({ status: 'stopped', action: '' })
  })

  it('says the task is over when it ends, is stopped or never starts; not while it still runs', async () => {
    const overFor = async (d: ReturnType<typeof fakeDesktop>) => {
      let over = 0
      await runHandoff({ ...d.deps, over: () => void over++ }, 'x')
      return over
    }
    expect(await overFor(fakeDesktop([state({ status: 'done' })]))).toBe(1)
    expect(await overFor(fakeDesktop([state({ status: 'failed' })]))).toBe(1)
    expect(await overFor(fakeDesktop([null], { aborted: () => true }))).toBe(1)
    expect(
      await overFor(fakeDesktop([], { start: async () => ({ ok: false, output: 'No.' }) }))
    ).toBe(1)
    // Waiting for the user, or still running at the wait limit: the desktop task goes on.
    expect(await overFor(fakeDesktop([state({ status: 'waiting' })]))).toBe(0)
    expect(await overFor(fakeDesktop([state()]))).toBe(0)
  })

  it('hands back after the wait limit, saying where the result will be', async () => {
    const d = fakeDesktop([state()])
    expect(await runHandoff(d.deps, 'x')).toMatchObject({ ok: true })
  })
})
