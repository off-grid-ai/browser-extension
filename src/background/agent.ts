// Agent mode wiring: real dependencies for shared/agent/run.ts. A shell (excluded from
// coverage) — the loop, tool validation, and every decision are in shared/agent and tested.

import browser from 'webextension-polyfill'
import { AgentGateway } from '@shared/gateway/agent'
import { runAgent, type ToolOutcome } from '@shared/agent/run'
import { canHandOff, HANDOFF_TOOL, runHandoff } from '@shared/agent/handoff'
import { holdLinkFor, tabOffer } from './browser-tasks'
import { actionMayNavigate, isOwnPage, stepLabel } from '@shared/agent/tools'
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

interface RunContext {
  readonly signal: AbortSignal
  readonly send: (event: ChatEvent) => void
  /** A paired Pro desktop does web tasks: web_use goes to it, in this run's tab. */
  readonly desktopWeb: boolean
}

function toolsFor(
  start: browser.Tabs.Tab | null,
  ctx: RunContext
): { run: (action: AgentAction) => Promise<ToolOutcome>; tab: () => browser.Tabs.Tab | null } {
  let tab = start
  const run = async (action: AgentAction): Promise<ToolOutcome> => {
    if (action.tool === 'search_chats') {
      return searchPreviousChats(action.query)
    }
    if (action.tool === 'desktop') {
      return action.name === HANDOFF_TOOL && ctx.desktopWeb && tab?.id !== undefined
        ? webUseHere(action, { tab: { ...tab, id: tab.id }, ctx })
        : runDesktop(action, ctx.signal)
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

/**
 * web_use in this run's tab: the desktop plans and does it there, through this extension, and
 * its plan and steps show as they happen (shared/agent/handoff.ts). Its result is the tool's
 * output, which the model answers from, as in the desktop's own chat.
 */
async function webUseHere(
  action: Extract<AgentAction, { tool: 'desktop' }>,
  run: { tab: browser.Tabs.Tab & { id: number }; ctx: RunContext }
): Promise<ToolOutcome> {
  const { tab, ctx } = run
  const goal = typeof action.args.goal === 'string' ? action.args.goal : ''
  const result = await holdLinkFor((linked) =>
    linked
      ? runHandoff(
          {
            start: (g) => {
              tabOffer.offer(tab.id)
              return desktop.runTool(HANDOFF_TOOL, { ...action.args, goal: g }, tab.id)
            },
            latest: (since) => desktop.latestTask(since),
            stop: (taskId) => desktop.stopTask(taskId),
            step: (e) => ctx.send({ type: 'step', ...e }),
            sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
            aborted: () => ctx.signal.aborted,
            now: Date.now
          },
          goal
        )
      : Promise.resolve(null)
  )
  if (!result) {
    // No live link (all-sites access is off): the desktop runs it in its own browser.
    return runDesktop(action, ctx.signal)
  }
  return result.ok
    ? { ok: true, untrusted: true, output: `The web task finished: ${result.answer}` }
    : { ok: false, untrusted: true, output: `The web task did not finish: ${result.message}` }
}

/** Whether a paired Pro desktop does this run's web tasks (it offers web_use, over the link). */
async function desktopDoesWeb(tab: browser.Tabs.Tab | null): Promise<boolean> {
  if (tab?.id === undefined) {
    return false
  }
  const state = await desktop.state().catch(() => null)
  const tools = await desktop.tools().catch(() => [])
  return canHandOff({ paired: state?.mode === 'sync' && state.paired, tools })
}

export async function runAgentMode(
  command: Start,
  controller: AbortController,
  send: (event: ChatEvent) => void
): Promise<void> {
  send({ type: 'accepted', usedPageText: true, usedImage: false })
  const start = await startingTab(command.tabId)
  const desktopWeb = await desktopDoesWeb(start)
  // The desktop's tools that fit this task join the run; with a desktop doing web tasks, as in
  // its own chat: web_use does the web work and the extension's page tools step aside.
  const catalog = desktopToolsForTask(await desktop.tools().catch(() => []), command.prompt, {
    webInDesktop: desktopWeb
  })
  const extraTools = catalog.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters }
  }))
  // The desktop's Text settings, shaped for short tool decisions.
  const read = await settings.get().catch(() => null)
  const sampling = agentOptions(read?.ok ? read.value : null)
  const tools = toolsFor(start, { signal: controller.signal, send, desktopWeb })
  const result = await runAgent(
    {
      desktopTools: new Set(catalog.map((t) => t.name)),
      complete: (messages, options) =>
        agentGateway.complete(command.model, messages, {
          signal: controller.signal,
          extraTools,
          sampling,
          // A run the user gave to web_use or computer_use is that tool's alone.
          browserTools: !desktopWeb && !namesTaskTool(command.prompt),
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
      desktopWeb,
      // The desktop's Maximum tool calls, as its own chat uses it.
      ...(read?.ok && read.value.maxToolCalls ? { maxSteps: read.value.maxToolCalls } : {})
    }
  )
  // The run is over, however it ended: its pointer leaves the page.
  const last = tools.tab()
  if (last) {
    void messageTab(last, { type: 'agent.end' }).catch(() => undefined)
  }
  if (result.ok) {
    send({ type: 'delta', content: result.answer, reasoning: '' })
    send({ type: 'done' })
  } else {
    send({ type: 'error', kind: result.kind, message: result.message })
  }
}
