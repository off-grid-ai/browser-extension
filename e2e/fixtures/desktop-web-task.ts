// The desktop's web_use, scripted for e2e: what Off Grid AI Desktop does when the panel hands
// it a task. It takes the chat's tab over the live socket (tab.adopt), plans, drives the page
// with its Playwright tools (page.call), and reports progress for tasks.latest. Synthetic
// shop page only.

import type { BrowserTaskProgress } from '../../integration-tests/fixtures/bridge/service'
import type { DesktopSide } from './desktop-bridge'

export interface ScriptedWebTask {
  start(tabId: number, goal: string): void
  latest(since: number, taskId?: string): BrowserTaskProgress | null
  stop(taskId: string): boolean
  /** The person takes the task over (only while it is waiting for them). */
  takeover(taskId: string): boolean
  /** How long each step takes, so a test can watch it run. */
  readonly pace: { stepMs: number }
  /** Stop after adopting the tab and wait for the person, offering Take Over. */
  readonly scenario: { needsUser: boolean }
}

const WAITING_CONTROLS = [
  { intent: 'stop', label: 'Stop' },
  { intent: 'takeover', label: 'Take over' }
]

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function createScriptedWebTask(side: () => Promise<DesktopSide>): ScriptedWebTask {
  const pace = { stepMs: 400 }
  const scenario = { needsUser: false }
  type Task = BrowserTaskProgress & {
    startedAt: number
    controls?: ReadonlyArray<{ intent: string; label: string }>
  }
  const takenOver = new Set<string>()
  const tasks = new Map<string, Task>()
  let nextId = 0
  const run = async (offeredTabId: number, id: string) => {
    let task = tasks.get(id)!
    const set = (change: Partial<Task>) => {
      task = tasks.get(id)!
      if (task.status === 'running') {
        task = { ...task, ...change }
        tasks.set(id, task)
      }
    }
    const step = (line: string) => set({ steps: [...task.steps, line] })
    const desk = await side()
    // As the desktop does: drive the tab the browser hands back (its own copy of the chat's tab).
    let tabId = offeredTabId
    const call = (tool: string, args: Record<string, unknown> = {}) => {
      if (tasks.get(id)?.status !== 'running') {
        throw new Error('Task stopped.')
      }
      return desk.request('page.call', { tabId, tool, args }) as Promise<{ text: string }>
    }
    let adopted = false
    try {
      await sleep(pace.stepMs)
      if (tasks.get(id)?.status !== 'running') {
        return
      }
      set({ plan: ['Search the shop for boots', 'Report the first result'], phase: 0 })
      tabId = ((await desk.request('tab.adopt', { tabId: offeredTabId })) as { tabId: number })
        .tabId
      adopted = true
      step('working in your tab in Chrome')
      if (scenario.needsUser) {
        // As Desktop does at a sign-in wall: it waits for the person and offers Take Over.
        set({ action: 'Sign in to continue', controls: WAITING_CONTROLS })
        while (tasks.get(id)?.status === 'running' && !takenOver.has(id)) {
          await sleep(100)
        }
        set({ status: 'done', action: '', controls: [], summary: 'You took over the task.' })
        return
      }
      set({ action: 'Finding the search box' })
      const ref = /textbox "Search products" \[ref=(e\d+)\]/.exec(
        (await call('browser_snapshot')).text
      )
      await sleep(pace.stepMs)
      set({ action: 'Typing boots' })
      await call('browser_type', { target: ref?.[1], text: 'boots', submit: true })
      step('typed "boots" into Search products and submitted')
      set({ phase: 1, action: 'Reading the results' })
      await sleep(pace.stepMs)
      const results = (await call('browser_snapshot')).text
      step('read the results')
      set({
        status: 'done',
        action: '',
        summary: results.includes('Trail boots')
          ? 'Searched the shop for boots. The first result is Trail boots.'
          : 'Searched the shop, but found no boots.'
      })
    } finally {
      // Desktop releases adopted pages in runInBrowser's finally, also after Stop.
      if (adopted) {
        await desk.request('cdp.detach', { tabId }).catch(() => undefined)
      }
    }
  }

  return {
    pace,
    scenario,
    takeover(taskId) {
      if (tasks.get(taskId)?.controls?.some((c) => c.intent === 'takeover') !== true) {
        return false
      }
      takenOver.add(taskId)
      return true
    },
    start(tabId) {
      const task: Task = {
        taskId: `web-${++nextId}`,
        status: 'running',
        summary: '',
        plan: [],
        phase: -1,
        steps: [],
        action: 'Planning the task',
        startedAt: Date.now()
      }
      tasks.set(task.taskId, task)
      void run(tabId, task.taskId).catch((error: unknown) => {
        const current = tasks.get(task.taskId)!
        if (current.status === 'running') {
          tasks.set(task.taskId, {
            ...current,
            status: 'failed',
            summary: error instanceof Error ? error.message : 'failed'
          })
        }
      })
    },
    latest: (since, taskId) => {
      const task = taskId === undefined ? [...tasks.values()].at(-1) : tasks.get(taskId)
      if (!task || task.startedAt < since) {
        return null
      }
      const { startedAt: _startedAt, ...progress } = task
      return progress
    },
    stop(taskId) {
      const task = tasks.get(taskId)
      if (!task || task.status !== 'running') {
        return false
      }
      tasks.set(taskId, { ...task, status: 'stopped', summary: 'Web Use stopped.', action: '' })
      return true
    }
  }
}
