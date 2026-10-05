// The agent's model call: one non-streaming completion with tools. Separate from the
// streaming chat client because the shape differs (tool calls arrive whole, not as deltas).

import { call, type GatewayResult } from './call'
import { DEFAULT_GATEWAY, type Transport } from './client'
import { agentBody, parseCompletion, type AgentMessage, type Completion } from '../agent/loop'
import { probeBody, readProbe, type ToolSupport } from '../agent/probe'

export class AgentGateway {
  constructor(
    private readonly transport: Transport,
    private readonly baseUrl: string = DEFAULT_GATEWAY
  ) {}

  complete(
    model: string,
    messages: readonly AgentMessage[],
    options: {
      signal?: AbortSignal
      extraTools?: readonly unknown[]
      sampling?: Readonly<Record<string, number>>
      noTools?: boolean
      browserTools?: boolean
    } = {}
  ): Promise<GatewayResult<Completion>> {
    const { signal, extraTools, sampling, noTools, browserTools } = options
    return call(this.transport, {
      url: `${this.baseUrl}/chat/completions`,
      init: {
        method: 'POST',
        body: agentBody(model, messages, {
          ...(extraTools ? { tools: extraTools } : {}),
          ...(sampling ? { options: sampling } : {}),
          ...(noTools ? { noTools } : {}),
          ...(browserTools === false ? { browserTools } : {})
        }),
        headers: { 'content-type': 'application/json' },
        ...(signal ? { signal } : {})
      },
      parse: parseCompletion
    })
  }

  /** Ask the model once whether it calls tools. Never throws. */
  async probeTools(model: string): Promise<ToolSupport> {
    try {
      const res = await this.transport.request(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        body: probeBody(model),
        headers: { 'content-type': 'application/json' }
      })
      return readProbe(res.status, await res.text())
    } catch {
      return 'unknown'
    }
  }
}
