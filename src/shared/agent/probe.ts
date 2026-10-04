// Does this model actually call tools? Asked once, with a tiny forced tool call.
//
// The gateway's `capabilities` tag is set for remote models only; llama-server does not
// report tool support. So the extension asks: one request, 16 tokens, tool_choice
// 'required'. A model whose chat template supports tools answers with a tool call; one that
// does not answers in prose, or the runtime refuses the `tools` field outright. The answer is
// cached per model, so the cost is paid once.

import { parseCompletion } from './loop'

export type ToolSupport = 'yes' | 'no' | 'unknown'

const PROBE_TOOL = {
  type: 'function',
  function: {
    name: 'ping',
    description: 'Call this tool.',
    parameters: { type: 'object', properties: {} }
  }
}

export function probeBody(model: string): string {
  return JSON.stringify({
    model,
    messages: [{ role: 'user', content: 'Call the ping tool.' }],
    tools: [PROBE_TOOL],
    tool_choice: 'required',
    // Thinking off: a reasoning model otherwise spends all 16 tokens thinking and never calls
    // the tool, which read as "cannot use tools" for models that can.
    chat_template_kwargs: { enable_thinking: false },
    max_tokens: 32,
    temperature: 0,
    stream: false
  })
}

/** Runtime errors that mean "this model or runtime cannot do tools", as opposed to "down". */
const NO_TOOLS = /jinja|tool|template|function call/i

export function readProbe(status: number, body: string): ToolSupport {
  if (status >= 200 && status < 300) {
    try {
      return parseCompletion(body).toolCalls.length > 0 ? 'yes' : 'no'
    } catch {
      return 'unknown'
    }
  }
  // 4xx/5xx that name tools or the template are a definite no. Anything else (no model,
  // overloaded, restarting) says nothing about tools, so it is not cached.
  return status >= 400 && NO_TOOLS.test(body) ? 'no' : 'unknown'
}
