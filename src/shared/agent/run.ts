// The agent loop, with every side effect injected.
//
// The worker supplies real dependencies (the gateway, the tab, the chat library); tests
// supply fakes. That keeps the loop's control flow (step budget, tool errors, cancellation,
// final answer) unit-tested even though everything it touches is an extension API.

import type { GatewayResult } from '../gateway/call'
import {
  AGENT_DESKTOP_PROMPT,
  AGENT_SYSTEM_PROMPT,
  assistantToolTurn,
  EMPTY_REPLY_NUDGE,
  FINAL_ANSWER_PROMPT,
  NO_ANSWER,
  MAX_AGENT_STEPS,
  OUT_OF_STEPS,
  PAGE_ELIDED,
  STALE_BATCH,
  STUCK_PROMPT,
  toolResult,
  type AgentMessage,
  type Completion
} from './loop'
import { isPageAction, parseDesktopCall, parseToolCall, stepLabel, type AgentAction } from './tools'
import { stepSummary } from './step-summary'
import { boundHistory } from '../chat/prompt'
import { RepeatGuard, REPEAT_REFUSED } from './repeat-guard'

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
  complete(
    messages: readonly AgentMessage[],
    options?: { readonly noTools?: boolean }
  ): Promise<GatewayResult<Completion>>
  run(action: AgentAction): Promise<ToolOutcome>
  step(event: StepEvent): void
  aborted(): boolean
  /** Clock for step durations; Date.now when absent. */
  now?(): number
  /**
   * Read the tab before the first step, as the desktop's web loop gives the page every step:
   * a model left to call read_page itself answered that it had no access to the page.
   */
  observe?(): Promise<ToolOutcome>
  /** Names of tools that run on the desktop, offered alongside the browser tools. */
  readonly desktopTools?: ReadonlySet<string>
  /** The run acts through the desktop's web_use in this tab (a paired Pro desktop). */
  readonly actsThroughDesktop?: boolean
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

type CallContext = {
  readonly stepId: string
  readonly guard: RepeatGuard
  readonly batch: { acted: boolean }
}

/** Why a valid call must not run now, or null. */
function refusal(action: AgentAction, { guard, batch }: CallContext): string | null {
  // One page action per fresh observation, as the desktop's web loop does.
  if (batch.acted && isPageAction(action)) {
    return STALE_BATCH
  }
  batch.acted ||= isPageAction(action)
  return guard.refuse(action) ? REPEAT_REFUSED : null
}

async function runCall(
  deps: AgentDeps,
  call: { id: string; name: string; arguments: string },
  ctx: CallContext
): Promise<AgentMessage> {
  const { stepId, guard } = ctx
  const parsed =
    parseDesktopCall(call.name, call.arguments, deps.desktopTools ?? new Set()) ??
    parseToolCall(call.name, call.arguments)
  if (!parsed.ok) {
    deps.step({ id: stepId, label: `Skipped ${call.name}`, status: 'failed' })
    return toolResult(call.id, `Error: ${parsed.reason}`, false)
  }
  const refused = refusal(parsed.action, ctx)
  if (refused) {
    deps.step({ id: stepId, label: stepLabel(parsed.action), status: 'failed' })
    return toolResult(call.id, refused, false)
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
  if (parsed.action.tool === 'read_page' && outcome.ok) {
    guard.observe(outcome.output)
  } else if (outcome.ok) {
    guard.record(parsed.action)
  }
  return toolResult(call.id, outcome.output, outcome.untrusted === true)
}

/**
 * Only the newest page snapshot stays in the conversation. Every read_page result otherwise
 * stays for the whole run, and a small model's context fills within a few steps.
 */
function keepLatestPage(messages: AgentMessage[], previous: number, latest: number): number {
  const old = messages[previous]
  if (old?.role === 'tool') {
    messages[previous] = { role: 'tool', tool_call_id: old.tool_call_id, content: PAGE_ELIDED }
  }
  return latest
}

/** Steps left at which the model is told to finish. */
const FINISH_WARNING = 3

/** Near the end of the budget, tells the model so on the turn's last tool result. */
function countStep(messages: AgentMessage[], step: number, limit: number): void {
  const last = messages.at(-1)
  if (last?.role === 'tool' && limit - step <= FINISH_WARNING) {
    messages[messages.length - 1] = {
      ...last,
      content: `${last.content}\n[Step ${Math.min(step, limit)} of ${limit}. Finish soon.]`
    }
  }
}

/** At the step limit or when stuck: one call, tools off, for what was and was not done. */
async function finalAnswer(
  deps: AgentDeps,
  messages: AgentMessage[],
  prompt: string
): Promise<AgentResult> {
  if (deps.aborted()) {
    return ABORTED
  }
  messages.push({ role: 'user', content: prompt })
  const result = await deps.complete(messages, { noTools: true })
  const summary = result.ok && result.value.toolCalls.length === 0 ? result.value.content : ''
  return { ok: true, answer: summary || OUT_OF_STEPS }
}

/** The task, with the open tab's page when it could be read (fenced as untrusted). */
/**
 * Where the run stands when its tab cannot be read: a new tab, a browser page, or a site
 * without access. Said plainly so the model opens the site itself instead of guessing or
 * handing a web task to the desktop. The reason is the extension's own wording, never page text.
 */
export function unreadableTab(output: string | undefined): string {
  const reason = (output ?? '').replace(/^Error:\s*/i, '').trim()
  return [
    `The user's tab cannot be read${reason ? ` (${reason.replace(/\.$/, '')})` : ''}.`,
    'It may be a new tab or a browser page. To visit a website, call navigate with its URL: it opens in this tab.'
  ].join(' ')
}

async function firstTurn(deps: AgentDeps, task: string, guard: RepeatGuard): Promise<string> {
  if (!deps.observe) {
    return task
  }
  deps.step({ id: 'step-0', label: 'Reading the page', status: 'running' })
  const page = await deps.observe().catch(() => null)
  // A new tab has nothing to read: that is where the run stands, not a failed step.
  deps.step({
    id: 'step-0',
    label: 'Reading the page',
    status: 'done',
    ...(page?.ok ? {} : { summary: 'Nothing to read in this tab.' })
  })
  if (!page?.ok) {
    return `${task}\n\n${unreadableTab(page?.output)}`
  }
  guard.observe(page.output)
  return `${task}\n\nThe page the user has open:\n${toolResult('', page.output, true).content}`
}

/** The answer to a call past the step limit, so every call the model made has one. */
const OVER_LIMIT = 'Not run: the step limit was reached.'

/** A model reply without tool calls finishes only when it answers or was already nudged. */
function replyAnswer(content: string, nudged: boolean): AgentResult | null {
  if (content.trim()) {
    return { ok: true, answer: content }
  }
  return nudged ? { ok: true, answer: NO_ANSWER } : null
}

/** Run the current tool batch without exceeding the step budget. Null means stopped. */
async function runBatch(
  deps: AgentDeps,
  calls: Completion['toolCalls'],
  {
    messages,
    guard,
    limit,
    steps,
    lastPage
  }: {
    messages: AgentMessage[]
    guard: RepeatGuard
    limit: number
    steps: number
    lastPage: number
  }
): Promise<[steps: number, lastPage: number] | null> {
  const batch = { acted: false }
  for (const call of calls) {
    if (deps.aborted()) {
      return null
    }
    // One reply can hold several calls: past the limit, each is answered, none is run.
    if (steps >= limit) {
      messages.push(toolResult(call.id, OVER_LIMIT, false))
      continue
    }
    steps++
    const index =
      messages.push(await runCall(deps, call, { stepId: `step-${steps}`, guard, batch })) - 1
    if (call.name === 'read_page') {
      lastPage = keepLatestPage(messages, lastPage, index)
    }
  }
  return [steps, lastPage]
}

export async function runAgent(deps: AgentDeps, input: AgentInput): Promise<AgentResult> {
  const guard = new RepeatGuard()
  const messages: AgentMessage[] = [
    {
      role: 'system',
      content: deps.actsThroughDesktop ? AGENT_DESKTOP_PROMPT : AGENT_SYSTEM_PROMPT
    },
    // The recent turns only, as chat does: a long chat would crowd out the run's own steps.
    ...boundHistory(input.history).map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: await firstTurn(deps, input.task, guard) }
  ]
  const limit = input.maxSteps ?? MAX_AGENT_STEPS
  let steps = 0
  let nudged = false
  let lastPage = -1

  while (steps < limit && !guard.stuck) {
    if (deps.aborted()) {
      return ABORTED
    }
    const result = await deps.complete(messages)
    if (!result.ok) {
      return { ok: false, kind: result.error.kind, message: result.error.message }
    }
    const completion = result.value
    if (completion.toolCalls.length === 0) {
      const answer = replyAnswer(completion.content, nudged)
      if (answer) {
        return answer
      }
      // An empty reply is the model declining to act, not a finished task: say so once.
      // As a user turn after an empty assistant one, since some templates need alternation.
      nudged = true
      messages.push(
        { role: 'assistant', content: '' },
        { role: 'user', content: EMPTY_REPLY_NUDGE }
      )
      continue
    }
    messages.push(assistantToolTurn(completion))
    const batchResult = await runBatch(deps, completion.toolCalls, {
      messages,
      guard,
      limit,
      steps,
      lastPage
    })
    if (!batchResult) {
      return ABORTED
    }
    ;[steps, lastPage] = batchResult
    countStep(messages, steps, limit)
  }
  return finalAnswer(deps, messages, guard.stuck ? STUCK_PROMPT : FINAL_ANSWER_PROMPT)
}
