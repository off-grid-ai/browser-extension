// The desktop's web_use, scripted for e2e: what Off Grid AI Desktop does when the panel hands
// it a task. It takes the chat's tab over the live socket (tab.adopt), plans, drives the page
// with its Playwright tools (page.call), and reports progress for tasks.latest. Synthetic
// shop page only.

import type { BrowserTaskProgress } from '../../integration-tests/fixtures/bridge/service'
import type { DesktopSide } from './desktop-bridge'

export interface ScriptedWebTask {
  start(tabId: number, goal: string): void
  latest(since: number): BrowserTaskProgress | null
  stop(taskId: string): boolean
  /** How long each step takes, so a test can watch it run. */
  readonly pace: { stepMs: number }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function createScriptedWebTask(side: () => Promise<DesktopSide>): ScriptedWebTask {
  const pace = { stepMs: 400 }
  let task: (BrowserTaskProgress & { startedAt: number }) | null = null
  const set = (change: Partial<BrowserTaskProgress>) => {
    if (task && task.status === 'running') {
      task = { ...task, ...change }
    }
  }
  const step = (line: string) => set({ steps: [...(task?.steps ?? []), line] })

  const run = async (offeredTabId: number) => {
    const desk = await side()
    // As the desktop does: drive the tab the browser hands back (its own copy of the chat's tab).
    let tabId = offeredTabId
    const call = (tool: string, args: Record<string, unknown> = {}) => {
      if (task?.status !== 'running') throw new Error('Task stopped.')
      return desk.request('page.call', { tabId, tool, args }) as Promise<{ text: string }>
    }
    let adopted = false
    try {
      await sleep(pace.stepMs)
      if (task?.status !== 'running') return
      set({ plan: ['Search the shop for boots', 'Report the first result'], phase: 0 })
      tabId = ((await desk.request('tab.adopt', { tabId: offeredTabId })) as { tabId: number })
        .tabId
      adopted = true
      step('working in your tab in Chrome')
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
      if (adopted) await desk.request('cdp.detach', { tabId }).catch(() => undefined)
    }
  }

  return {
    pace,
    start(tabId) {
      task = {
        taskId: `web-${Date.now()}`,
        status: 'running',
        summary: '',
        plan: [],
        phase: -1,
        steps: [],
        action: 'Planning the task',
        startedAt: Date.now()
      }
      void run(tabId).catch((error: unknown) =>
        set({ status: 'failed', summary: error instanceof Error ? error.message : 'failed' })
      )
    },
    latest: (since) => (task && task.startedAt >= since ? task : null),
    stop(taskId) {
      if (task?.taskId !== taskId || task.status !== 'running') {
        return false
      }
      task = { ...task, status: 'stopped', summary: 'Web Use stopped.', action: '' }
      return true
    }
  }
}
