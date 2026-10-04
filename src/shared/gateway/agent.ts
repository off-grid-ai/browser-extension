// The agent's model call: one non-streaming completion with tools. Separate from the
// streaming chat client because the shape differs (tool calls arrive whole, not as deltas).

import { call, type GatewayResult } from './call'
import { DEFAULT_GATEWAY, type Transport } from './client'
import { agentBody, parseCompletion, type AgentMessage, type Completion } from '../agent/loop'

export class AgentGateway {
  constructor(
    private readonly transport: Transport,
    private readonly baseUrl: string = DEFAULT_GATEWAY
  ) {}

  complete(
    model: string,
    messages: readonly AgentMessage[],
    signal?: AbortSignal
  ): Promise<GatewayResult<Completion>> {
    return call(this.transport, {
      url: `${this.baseUrl}/chat/completions`,
      init: {
        method: 'POST',
        body: agentBody(model, messages),
        headers: { 'content-type': 'application/json' },
        ...(signal ? { signal } : {})
      },
      parse: parseCompletion
    })
  }
}
