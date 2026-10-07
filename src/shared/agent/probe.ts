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

/** A cached "no" is asked again after this long: a model update or a one-off bad answer. */
export const NO_TOOLS_TTL_MS = 24 * 60 * 60 * 1000

export interface CachedSupport {
  readonly answer: 'yes' | 'no'
  readonly at: number
}

/** The remembered answer still in force, or null to probe again. */
export function cachedSupport(entry: unknown, now: number): ToolSupport | null {
  if (entry === 'yes') {
    // Stored before answers carried a time.
    return 'yes'
  }
  if (typeof entry !== 'object' || entry === null) {
    return null
  }
  const { answer, at } = entry as Partial<CachedSupport>
  if (answer === 'yes') {
    return 'yes'
  }
  return answer === 'no' && typeof at === 'number' && now - at < NO_TOOLS_TTL_MS ? 'no' : null
}

export interface SupportStoreDeps {
  /** The remembered answers, as stored (untrusted). */
  read(): Promise<Record<string, unknown> | undefined>
  write(answers: Record<string, unknown>): Promise<void>
  probe(model: string): Promise<ToolSupport>
  /** Which desktop answers now (its address): one model name can differ between desktops. */
  desktop(): Promise<string>
  now(): number
}

/** Where one desktop's answer for one model is remembered. */
export function supportKey(desktop: string, model: string): string {
  return JSON.stringify([desktop, model])
}

/**
 * Tool support per desktop and model: a remembered answer while it holds, else one probe,
 * remembered for that desktop only.
 */
export function rememberedSupport(deps: SupportStoreDeps): (model: string) => Promise<ToolSupport> {
  return async (model) => {
    const key = supportKey(await deps.desktop(), model)
    const stored = await deps.read()
    const cached = cachedSupport(stored?.[key], deps.now())
    if (cached) {
      return cached
    }
    const answer = await deps.probe(model)
    // 'unknown' (gateway down, model loading) is not an answer about the model; ask again later.
    if (answer !== 'unknown') {
      await deps.write({ ...(stored ?? {}), [key]: { answer, at: deps.now() } })
    }
    return answer
  }
}
