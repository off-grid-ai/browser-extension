// Agent mode wiring: real dependencies for shared/agent/run.ts. A shell (excluded from
// coverage) — the loop, tool validation, and every decision are in shared/agent and tested.

import browser from 'webextension-polyfill'
import { AgentGateway } from '@shared/gateway/agent'
import { runAgent, type ToolOutcome } from '@shared/agent/run'
import { stepLabel } from '@shared/agent/tools'
import type { AgentAction } from '@shared/agent/tools'
import { LIBRARY_KEY, parseLibrary, searchChats } from '@shared/chat/library'
import type { ChatEvent, ChatCommand } from '@shared/messaging/port'
import { fetchTransport } from './transport'
import { goBackActiveTab, messageActiveTab, navigateActiveTab } from './tab-access'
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

async function runTool(action: AgentAction): Promise<ToolOutcome> {
  switch (action.tool) {
    case 'read_page': {
      const r = await messageActiveTab<{ text: string }>({ type: 'agent.snapshot' })
      return r.ok
        ? { ok: true, untrusted: true, output: r.value.text }
        : { ok: false, output: `Error: ${r.reason}` }
    }
    case 'navigate':
      return { ok: true, output: await navigateActiveTab(action.url) }
    case 'go_back':
      return { ok: true, output: await goBackActiveTab() }
    case 'search_chats':
      return searchPreviousChats(action.query)
    case 'desktop': {
      // Runs on Off Grid AI Desktop, behind its own approval rules.
      const run = await desktop.runTool(action.name, action.args)
      return { ok: run.ok, output: run.output, untrusted: true }
    }
    default: {
      const r = await messageActiveTab<{ ok: boolean; message: string; label?: string }>({
        type: 'agent.act',
        action
      })
      return r.ok
        ? { ok: r.value.ok, output: r.value.message, label: stepLabel(action, r.value.label) }
        : { ok: false, output: `Error: ${r.reason}` }
    }
  }
}

export async function runAgentMode(
  command: Start,
  controller: AbortController,
  send: (event: ChatEvent) => void
): Promise<void> {
  send({ type: 'accepted', usedPageText: true, usedImage: false })
  // The desktop's tools (native and connectors) join the browser tools for this run.
  const catalog = await desktop.tools().catch(() => [])
  const extraTools = catalog.map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters }
  }))
  // The desktop's Text settings, shaped for short tool decisions.
  const read = await settings.get().catch(() => null)
  const sampling = agentOptions(read?.ok ? read.value : null)
  const result = await runAgent(
    {
      desktopTools: new Set(catalog.map((t) => t.name)),
      complete: (messages, options) =>
        agentGateway.complete(command.model, messages, {
          signal: controller.signal,
          extraTools,
          sampling,
          ...options
        }),
      run: runTool,
      step: (e) => send({ type: 'step', ...e }),
      aborted: () => controller.signal.aborted
    },
    { task: command.prompt, history: command.history ?? [] }
  )
  if (result.ok) {
    send({ type: 'delta', content: result.answer, reasoning: '' })
    send({ type: 'done' })
  } else {
    send({ type: 'error', kind: result.kind, message: result.message })
  }
}
