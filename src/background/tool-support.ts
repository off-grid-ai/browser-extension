// Tool-calling support per model, probed once and remembered (a no for a day). A shell (excluded from
// coverage): the probe, its reading and what is remembered are shared/agent/probe.ts.

import browser from 'webextension-polyfill'
import { AgentGateway } from '@shared/gateway/agent'
import { rememberedSupport, type ToolSupport } from '@shared/agent/probe'
import { fetchTransport } from './transport'

const KEY = 'offgrid.toolsupport.v1'
const gateway = new AgentGateway(fetchTransport)

const support = rememberedSupport({
  read: async () =>
    (await browser.storage.local.get(KEY))[KEY] as Record<string, unknown> | undefined,
  write: (answers) => browser.storage.local.set({ [KEY]: answers }),
  probe: (model) => gateway.probeTools(model),
  now: Date.now
})

export function probeToolSupport(model: string): Promise<ToolSupport> {
  return support(model)
}
