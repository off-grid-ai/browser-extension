// Agent mode wiring: real dependencies for shared/agent/run.ts. A shell (excluded from
// coverage) — the loop, tool validation, and every decision are in shared/agent and tested.

import browser from 'webextension-polyfill'
import { AgentGateway } from '@shared/gateway/agent'
import { runAgent, type AgentResult, type ToolOutcome } from '@shared/agent/run'
import {
  HANDOFF_TOOL,
  HERE_LABEL,
  NO_LINK,
  routeAgent,
  runHandoff,
  type AgentRoute
} from '@shared/agent/handoff'
import { frameLog, holdLinkFor, tabOffer } from './browser-tasks'
import { actionMayNavigate, isOwnPage, stepLabel } from '@shared/agent/tools'
import { cleanSuggestion, suggestionMessages } from '@shared/agent/next-action'
import { desktopToolsForTask, namesTaskTool } from '@shared/agent/desktop-tools'
import { awaitDesktopTask, TASK_TOOLS } from '@shared/agent/desktop-task-wait'
import type { AgentAction } from '@shared/agent/tools'
import { LIBRARY_KEY, parseLibrary, searchChats } from '@shared/chat/library'
import type { ChatEvent, ChatCommand } from '@shared/messaging/port'
import { fetchTransport } from './transport'
import {
  activeTab,
  actInTab,
  goBackTab,
  messageTab,
  navigateTab,
  SETTLE_MS,
  tabSettled
} from './tab-access'
import { desktop } from './desktop'
import { settings } from './requests'
import { agentOptions } from '@shared/gateway/text-settings'

const agentGateway = new AgentGateway(fetchTransport)

type Start = Extract<ChatCommand, { type: 'start' }>

async function searchPreviousChats(query: string): Promise<ToolOutcome> {
  const stored = await browser.storage.local.get(LIBRARY_KEY)
  const hits = searchChats(parseLibrary(stored[LIBRARY_KEY]), query, { limit: 5 })
  if (hits.length === 0) {
    return { ok: true, output: `No previous chats mention "${query}".` }
  }
  const lines = hits.map(
    (h) => `- "${h.title}" (${new Date(h.updatedAt).toISOString().slice(0, 10)}): ${h.snippet}`
  )
  // Previous chats can quote page text, so they are fenced like page content.
  return { ok: true, untrusted: true, output: `Matching previous chats:\n${lines.join('\n')}` }
}

type PageReply = { ok: boolean; message: string; label?: string }

/** A page action in the run's tab, waiting for any page it opens (tab-access actInTab). */
async function act(tab: browser.Tabs.Tab, action: AgentAction): Promise<ToolOutcome> {
  const tabId = tab.id ?? -1
  const { reply, navigated } = await actInTab(tabId, actionMayNavigate(action), async () => {
    const r = await messageTab<PageReply>(tab, { type: 'agent.act', action })
    return r.ok ? r.value : null
  })
  if (reply) {
    return { ok: reply.ok, output: reply.message, label: stepLabel(action, reply.label) }
  }
  // The action left the page before it could answer: it did happen.
  return navigated
    ? { ok: true, output: 'Done. The page changed; call read_page to see it.' }
    : { ok: false, output: 'Error: The page did not answer.' }
}

async function readPage(tab: browser.Tabs.Tab): Promise<ToolOutcome> {
  await tabSettled(tab.id ?? -1, SETTLE_MS)
  // The tab's current URL, so a page opened by the last step is the one read.
  const current = await browser.tabs.get(tab.id ?? -1).catch(() => tab)
  const r = await messageTab<{ text: string }>(current, { type: 'agent.snapshot' })
  return r.ok
    ? { ok: true, untrusted: true, output: r.value.text }
    : { ok: false, output: `Error: ${r.reason}` }
}

/**
 * The run's tab: the one its chat belongs to, else the active one. Never the panel's own page.
 * A new tab or a browser page is still the run's: navigate opens the site in it.
 */
async function startingTab(tabId: number | undefined): Promise<browser.Tabs.Tab | null> {
  const tab =
    tabId === undefined ? await activeTab() : await browser.tabs.get(tabId).catch(() => null)
  return tab?.id !== undefined && !isOwnPage(tab.url, browser.runtime.getURL('')) ? tab : null
}

/** With no tab at all, navigate opens one, which the run then keeps. */
async function openTab(url: string): Promise<browser.Tabs.Tab> {
  const tab = await browser.tabs.create({ url, active: true })
  await tabSettled(tab.id ?? -1, SETTLE_MS)
  return tab
}

/**
 * The run's tools, bound to the tab it started in: switching tabs mid-run must not move the
 * agent onto whatever the user is looking at now.
 */
/**
 * A desktop tool, behind the desktop's own approval rules. web_use and computer_use answer
 * "started" at once, so the run waits for the task's result (shared/agent/desktop-task-wait).
 */
async function runDesktop(
  action: Extract<AgentAction, { tool: 'desktop' }>,
  signal: AbortSignal
): Promise<ToolOutcome> {
  // A little before now: the desktop may stamp the task as it accepts the call.
  const since = Date.now() - 5000
  const run = await desktop.runTool(action.name, action.args)
  if (!run.ok || !TASK_TOOLS.has(action.name)) {
    return { ok: run.ok, output: run.output, untrusted: true }
  }
  const output = await awaitDesktopTask(
    {
      latest: () => desktop.latestTask(since),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      aborted: () => signal.aborted,
      now: Date.now
    },
    run.output
  )
  return { ok: true, output, untrusted: true }
}

function toolsFor(
  start: browser.Tabs.Tab | null,
  signal: AbortSignal
): { run: (action: AgentAction) => Promise<ToolOutcome>; tab: () => browser.Tabs.Tab | null } {
  let tab = start
  const run = async (action: AgentAction): Promise<ToolOutcome> => {
    if (action.tool === 'search_chats') {
      return searchPreviousChats(action.query)
    }
    if (action.tool === 'desktop') {
      return runDesktop(action, signal)
    }
    if (!tab?.id && action.tool === 'navigate') {
      tab = await openTab(action.url)
      return { ok: true, output: `Opened ${action.url} in a new tab.` }
    }
    if (!tab?.id) {
      return { ok: false, output: 'Error: No tab is open. Use navigate to open one.' }
    }
    switch (action.tool) {
      case 'read_page':
        return readPage(tab)
      case 'navigate':
        return { ok: true, output: await navigateTab(tab.id, action.url) }
      case 'go_back':
        return { ok: true, output: await goBackTab(tab.id) }
      default:
        return act(await browser.tabs.get(tab.id).catch(() => tab as browser.Tabs.Tab), action)
    }
  }
  return { run, tab: () => tab }
}

type Send = (event: ChatEvent) => void

/**
 * The task to Off Grid AI Desktop's web_use, as it is, in the chat's tab: the desktop plans it,
 * decides each step and checks the page; the panel shows its plan and steps live and gives its
 * summary as the answer (shared/agent/handoff.ts). Null when the live link cannot open.
 */
function handOff(
  goal: string,
  run: { tab: browser.Tabs.Tab & { id: number }; controller: AbortController },
  send: Send
): Promise<AgentResult | null> {
  const { tab, controller } = run
  frameLog.watch(tab.id)
  const work = holdLinkFor((linked) =>
    linked
      ? runHandoff(
          {
            start: (goal) => {
              tabOffer.offer(tab.id)
              return desktop.runTool(HANDOFF_TOOL, { goal }, tab.id)
            },
            latest: (since) => desktop.latestTask(since),
            stop: (taskId) => desktop.stopTask(taskId),
            task: (task) => send({ type: 'task', task }),
            frames: () => frameLog.take(tab.id),
            frame: (frame) => send({ type: 'taskFrame', frame }),
            sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
            aborted: () => controller.signal.aborted,
            now: Date.now
          },
          goal
        )
      : Promise.resolve(null)
  )
  return work.finally(() => frameLog.unwatch(tab.id))
}

/** The extension's own loop: no paired Pro desktop, no tab, or no live link. */
async function runHere(
  command: Start,
  run: { start: browser.Tabs.Tab | null; controller: AbortController },
  send: Send,
  /** A paired Pro desktop and a tab: web tasks go to the desktop's web_use in this tab. */
  webUseTab?: browser.Tabs.Tab & { id: number }
): Promise<{ result: AgentResult; tab: browser.Tabs.Tab | null }> {
  const { start, controller } = run
  // The desktop's tools that fit this task join the browser tools for this run.
  const catalog = desktopToolsForTask(await desktop.tools().catch(() => []), command.prompt, {
    webUse: webUseTab !== undefined
  })
  const extraTools = catalog.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters }
  }))
  // The desktop's Text settings, shaped for short tool decisions.
  const read = await settings.get().catch(() => null)
  const sampling = agentOptions(read?.ok ? read.value : null)
  const own = toolsFor(start, controller.signal)
  // The model chose web_use: the desktop plans and drives this tab, shown live as its Web Use
  // row, and its result goes back to the model to answer from.
  const tools = {
    ...own,
    run: async (action: AgentAction): Promise<ToolOutcome> => {
      if (!webUseTab || action.tool !== 'desktop' || action.name !== HANDOFF_TOOL) {
        return own.run(action)
      }
      const goal = typeof action.args.goal === 'string' && action.args.goal.trim()
      const handed = await handOff(goal || command.prompt, { tab: webUseTab, controller }, send)
      if (!handed) return { ok: false, output: NO_LINK }
      return handed.ok
        ? { ok: true, output: handed.answer, untrusted: true }
        : { ok: false, output: handed.message }
    }
  }
  const result = await runAgent(
    {
      desktopTools: new Set(catalog.map((t) => t.name)),
      complete: (messages, options) =>
        agentGateway.complete(command.model, messages, {
          signal: controller.signal,
          extraTools,
          sampling,
          // With the desktop's web_use, as in OGAD's chat, the page tools step aside; a run the
          // user gave to web_use or computer_use is that tool's alone.
          browserTools: !webUseTab && !namesTaskTool(command.prompt),
          ...options
        }),
      run: tools.run,
      // The tab's page comes with the task, so the model starts from what the user sees; or,
      // when it cannot be read (a new tab), a note saying so (run.ts unreadableTab).
      ...(start ? { observe: () => readPage(start) } : {}),
      step: (e) => send({ type: 'step', ...e }),
      aborted: () => controller.signal.aborted
    },
    {
      task: command.prompt,
      history: command.history ?? [],
      // The desktop's Maximum tool calls, as its own chat uses it.
      ...(read?.ok && read.value.maxToolCalls ? { maxSteps: read.value.maxToolCalls } : {})
    }
  )
  return { result, tab: tools.tab() }
}

async function route(tab: browser.Tabs.Tab | null): Promise<AgentRoute> {
  const state = await desktop.state().catch(() => null)
  const tools = await desktop.tools().catch(() => [])
  return routeAgent({
    paired: state?.mode === 'sync' && state.paired,
    tools,
    tab: tab?.id !== undefined
  })
}

/** Runs the task where the route says, and says so as the first row. */
async function runRouted(
  command: Start,
  run: { start: browser.Tabs.Tab | null; controller: AbortController },
  send: Send
): Promise<{ result: AgentResult; tab: browser.Tabs.Tab | null }> {
  const { start } = run
  const path = await route(start)
  if (path.desktop && start?.id !== undefined) {
    const tab = { ...start, id: start.id }
    // The model decides, as in OGAD's chat: a web task goes to web_use, anything else is
    // answered. Only a task the user gave to web_use by name goes straight to the desktop.
    if (!/\bweb_use\b/.test(command.prompt)) {
      return runHere(command, run, send, tab)
    }
    // The Web Use row is the route here (task events): no row of its own.
    const handed = await handOff(command.prompt, { tab, ...run }, send)
    if (handed) {
      return { result: handed, tab: start }
    }
    send({ type: 'step', id: 'route', label: HERE_LABEL, status: 'done', summary: NO_LINK })
  } else if (!path.desktop) {
    send({ type: 'step', id: 'route', label: HERE_LABEL, status: 'done', summary: path.why })
  }
  return runHere(command, run, send)
}

export async function runAgentMode(
  command: Start,
  controller: AbortController,
  send: Send
): Promise<void> {
  send({ type: 'accepted', usedPageText: true, usedImage: false })
  const start = await startingTab(command.tabId)
  if (start?.id !== undefined) {
    workingTabs.add(start.id)
  }
  const ran = await runRouted(command, { start, controller }, send).finally(() => {
    if (start?.id !== undefined) {
      workingTabs.delete(start.id)
    }
  })
  // The run is over, however it ended: its pointer and bar leave the page.
  if (ran.tab) {
    void messageTab(ran.tab, { type: 'agent.end' }).catch(() => undefined)
  }
  if (ran.result.ok) {
    send({ type: 'delta', content: ran.result.answer, reasoning: '' })
    send({ type: 'done' })
    void suggestNext(command, ran, send)
  } else {
    send({ type: 'error', kind: ran.result.kind, message: ran.result.message })
  }
}

/**
 * After a run, one next step to offer as the composer's placeholder. Best effort and quiet: a
 * slow or odd reply offers nothing. Text only, so it never acts.
 */
async function suggestNext(
  command: Start,
  ran: { result: AgentResult; tab: browser.Tabs.Tab | null },
  send: Send
): Promise<void> {
  if (!ran.result.ok) {
    return
  }
  const tab = ran.tab?.id ? await browser.tabs.get(ran.tab.id).catch(() => null) : null
  const reply = await agentGateway
    .complete(
      command.model,
      suggestionMessages({
        asked: command.prompt,
        answer: ran.result.answer,
        ...(tab?.title ? { pageTitle: tab.title } : {})
      }),
      {
        noTools: true,
        sampling: { temperature: 0.3, max_tokens: 40 },
        signal: AbortSignal.timeout(15_000)
      }
    )
    .catch(() => null)
  const text = reply?.ok ? cleanSuggestion(reply.value.content) : null
  if (text) {
    send({ type: 'suggest', text })
  }
}

/** Tabs a run is working in now: a page that loads there gets the working bar back at once. */
const workingTabs = new Set<number>()

export function registerWorkingTabs(): void {
  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.status === 'complete' && workingTabs.has(tabId)) {
      void messageTab(tab, { type: 'agent.show' }).catch(() => undefined)
    }
  })
}
