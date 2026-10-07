// Tool-calling support per desktop and model, probed once and remembered (a no for a day). A shell (excluded from
// coverage): the probe, its reading and what is remembered are shared/agent/probe.ts.

import browser from 'webextension-polyfill'
import { AgentGateway } from '@shared/gateway/agent'
import { rememberedSupport, type ToolSupport } from '@shared/agent/probe'
import { fetchTransport, gatewayAddress } from './transport'

// v2 keys each answer by desktop address too; v1 answers name no desktop, so they are left behind.
const KEY = 'offgrid.toolsupport.v2'
const gateway = new AgentGateway(fetchTransport)

const support = rememberedSupport({
  read: async () =>
    (await browser.storage.local.get(KEY))[KEY] as Record<string, unknown> | undefined,
  write: (answers) => browser.storage.local.set({ [KEY]: answers }),
  probe: (model) => gateway.probeTools(model),
  desktop: gatewayAddress,
  now: Date.now
})

export function probeToolSupport(model: string): Promise<ToolSupport> {
  return support(model)
}
