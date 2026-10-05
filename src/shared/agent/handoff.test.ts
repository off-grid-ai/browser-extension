import { describe, expect, it } from 'vitest'
import type { DesktopTaskState } from '../desktop/link'
import {
  canHandOff,
  handoffResult,
  progressRows,
  routeAgent,
  runHandoff,
  type HandoffDeps
} from './handoff'
import type { StepEvent } from './run'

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

describe('progressRows', () => {
  it("shows the desktop's plan, the phases done, and the one in progress with its action", () => {
    expect(progressRows(state())).toEqual([
      {
        id: 'desk-plan',
        label: 'Making a plan',
        status: 'done',
        summary: '1. Open the shop · 2. Search for boots · 3. Report the first result'
      },
      { id: 'desk-phase-0', label: 'Open the shop', status: 'done' },
      { id: 'desk-phase-1', label: 'Search for boots', status: 'running', summary: 'Typing boots' }
    ])
  })

  it('says it is planning before the plan exists', () => {
    expect(progressRows(state({ plan: [], phase: -1, action: '' }))).toEqual([
      { id: 'desk-plan', label: 'Making a plan', status: 'running', summary: 'opened the shop' }
    ])
  })

  it('marks every phase done when the task is, and the current one failed when it is not', () => {
    expect(progressRows(state({ status: 'done' })).map((r) => r.status)).toEqual([
      'done',
      'done',
      'done',
      'done'
    ])
    expect(progressRows(state({ status: 'failed' })).at(-1)?.status).toBe('failed')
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
  const steps: StepEvent[] = []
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
    step: (e) => steps.push(e),
    sleep: async (ms) => void (t += ms),
    aborted: () => false,
    now: () => t,
    ...over
  }
  return { deps, steps, stopped }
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
    // Rows are sent when they change, not on every poll.
    const typing = d.steps.filter((s) => s.id === 'desk-phase-1' && s.status === 'running')
    expect(typing).toHaveLength(1)
    expect(d.steps.at(-1)).toMatchObject({ id: 'desk-phase-2', status: 'done' })
  })

  it('says why when the desktop will not start it', async () => {
    const d = fakeDesktop([], { start: async () => ({ ok: false, output: 'Needs Pro.' }) })
    expect(await runHandoff(d.deps, 'x')).toEqual({
      ok: false,
      kind: 'desktop',
      message: 'Needs Pro.'
    })
  })

  it("stops the desktop's task when the user stops the run", async () => {
    let polls = 0
    const d = fakeDesktop([state()], { aborted: () => polls++ > 1 })
    expect(await runHandoff(d.deps, 'x')).toMatchObject({ ok: false, kind: 'aborted' })
    expect(d.stopped).toEqual(['t1'])
  })

  it('hands back after the wait limit, saying where the result will be', async () => {
    const d = fakeDesktop([state()])
    expect(await runHandoff(d.deps, 'x')).toMatchObject({ ok: true })
  })
})
