// The agent loop, with every side effect injected.
//
// The worker supplies real dependencies (the gateway, the tab, the chat library); tests
// supply fakes. That keeps the loop's control flow (step budget, tool errors, cancellation,
// final answer) unit-tested even though everything it touches is an extension API.

import type { GatewayResult } from '../gateway/call'
import {
  AGENT_SYSTEM_PROMPT,
  assistantToolTurn,
  MAX_AGENT_STEPS,
  OUT_OF_STEPS,
  toolResult,
  type AgentMessage,
  type Completion
} from './loop'
import { parseDesktopCall, parseToolCall, stepLabel, type AgentAction } from './tools'
import { stepSummary } from './step-summary'

export interface StepEvent {
  readonly id: string
  readonly label: string
  readonly status: 'running' | 'done' | 'failed'
  /** On a finished step: its one-line result. */
  readonly summary?: string
  /** On a finished step: how long it ran. */
  readonly ms?: number
}

export interface ToolOutcome {
  readonly ok: boolean
  /** Fed back to the model. */
  readonly output: string
  /** True when the output is page-derived and must be fenced as untrusted. */
  readonly untrusted?: boolean
  /** A friendlier label for the step, once the target element is known. */
  readonly label?: string
}

export interface AgentDeps {
  complete(messages: readonly AgentMessage[]): Promise<GatewayResult<Completion>>
  run(action: AgentAction): Promise<ToolOutcome>
  step(event: StepEvent): void
  aborted(): boolean
  /** Clock for step durations; Date.now when absent. */
  now?(): number
  /** Names of tools that run on the desktop, offered alongside the browser tools. */
  readonly desktopTools?: ReadonlySet<string>
}

export interface AgentInput {
  readonly task: string
  readonly history: readonly { role: 'user' | 'assistant'; content: string }[]
  readonly maxSteps?: number
}

export type AgentResult =
  | { readonly ok: true; readonly answer: string }
  | { readonly ok: false; readonly kind: string; readonly message: string }

const ABORTED: AgentResult = { ok: false, kind: 'aborted', message: 'Stopped.' }

async function runCall(
  deps: AgentDeps,
  call: { id: string; name: string; arguments: string },
  stepId: string
): Promise<AgentMessage> {
  const parsed =
    parseDesktopCall(call.name, call.arguments, deps.desktopTools ?? new Set()) ??
    parseToolCall(call.name, call.arguments)
  if (!parsed.ok) {
    deps.step({ id: stepId, label: `Skipped ${call.name}`, status: 'failed' })
    return toolResult(call.id, `Error: ${parsed.reason}`, false)
  }
  deps.step({ id: stepId, label: stepLabel(parsed.action), status: 'running' })
  const now = deps.now ?? Date.now
  const started = now()
  let outcome: ToolOutcome
  try {
    outcome = await deps.run(parsed.action)
  } catch (error) {
    outcome = {
      ok: false,
      output: `Error: ${error instanceof Error ? error.message : String(error)}`
    }
  }
  deps.step({
    id: stepId,
    label: outcome.label ?? stepLabel(parsed.action),
    status: outcome.ok ? 'done' : 'failed',
    summary: stepSummary(parsed.action, outcome),
    ms: Math.max(0, now() - started)
  })
  return toolResult(call.id, outcome.output, outcome.untrusted === true)
}

export async function runAgent(deps: AgentDeps, input: AgentInput): Promise<AgentResult> {
  const messages: AgentMessage[] = [
    { role: 'system', content: AGENT_SYSTEM_PROMPT },
    ...input.history.map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: input.task }
  ]
  const limit = input.maxSteps ?? MAX_AGENT_STEPS
  let steps = 0

  while (steps < limit) {
    if (deps.aborted()) {
      return ABORTED
    }
    const result = await deps.complete(messages)
    if (!result.ok) {
      return { ok: false, kind: result.error.kind, message: result.error.message }
    }
    const completion = result.value
    if (completion.toolCalls.length === 0) {
      return { ok: true, answer: completion.content || 'Done.' }
    }
    messages.push(assistantToolTurn(completion))
    for (const call of completion.toolCalls) {
      if (deps.aborted()) {
        return ABORTED
      }
      steps++
      messages.push(await runCall(deps, call, `step-${steps}`))
    }
  }
  return { ok: true, answer: OUT_OF_STEPS }
}
