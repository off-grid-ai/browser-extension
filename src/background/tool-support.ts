// Tool-calling support per model, probed once and remembered (a no for a day). A shell (excluded from
// coverage): the probe and its reading are shared/agent/probe.ts.

import browser from 'webextension-polyfill'
import { AgentGateway } from '@shared/gateway/agent'
import { cachedSupport, type ToolSupport } from '@shared/agent/probe'
import { fetchTransport } from './transport'

const KEY = 'offgrid.toolsupport.v1'
const gateway = new AgentGateway(fetchTransport)

export async function probeToolSupport(model: string): Promise<ToolSupport> {
  const stored = (await browser.storage.local.get(KEY))[KEY] as Record<string, unknown> | undefined
  const cached = cachedSupport(stored?.[model], Date.now())
  if (cached) {
    return cached
  }
  const answer = await gateway.probeTools(model)
  // 'unknown' (gateway down, model loading) is not an answer about the model; ask again later.
  if (answer !== 'unknown') {
    await browser.storage.local.set({
      [KEY]: { ...(stored ?? {}), [model]: { answer, at: Date.now() } }
    })
  }
  return answer
}
