// The chat transcript's shapes, on their own so the reducer (chat-state.ts) and its pure
// helpers (chat-history.ts, chat-variants.ts) can share them without importing each other.

import type { QueueHold } from './chat-queue'
import type { GenerationMetrics } from '@shared/chat/generation-metrics'
import type { TaskFrame, TaskGuidanceResult, TaskView } from '@shared/agent/task-view'

export interface Message {
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly desktopTurnIndex?: number
  /** Desktop's id for this turn, so a version of it can be chosen there. */
  readonly desktopId?: string
  /** Where this turn sits among its versions on Desktop. */
  readonly desktopVersions?: { readonly index: number; readonly count: number }
  /** Desktop's saved branch containing this answer. Display/navigation metadata only. */
  readonly desktopConversationId?: string
  /** Set when this assistant turn ended in a failure. */
  readonly error?: string
  /** The user stopped this turn: what arrived is kept, and it is not an error (as the desktop). */
  readonly stopped?: boolean
  /** True while tokens are still arriving for this turn. */
  readonly streaming?: boolean
  /** On an assistant turn: the model's reasoning, shown collapsed under "Thought process". */
  readonly reasoning?: string
  /** On an assistant turn: the agent's steps, in order. */
  readonly steps?: readonly AgentStep[]
  /** On an assistant turn: the desktop's web task it handed over (OGAM's task row). */
  readonly task?: TaskView
  /** That task's step screens, in order. Memory only: never saved, never synced. */
  readonly frames?: readonly TaskFrame[]
  /** Desktop's answer to the last guidance the user sent that task. */
  readonly guidance?: TaskGuidanceResult
  /** On an assistant turn: a generated image. */
  readonly image?: string
  /** On a user turn: the context the worker confirmed it sent with it. */
  readonly context?: { readonly page: boolean; readonly image: boolean }
  /** When the turn was sent or started, epoch ms. Absent on restored turns. */
  readonly createdAt?: number
  /** On a finished assistant turn: how long it took. */
  readonly generationMs?: number
  /** On a finished assistant turn: what the server reported (Generation details). */
  readonly metrics?: GenerationMetrics
  /** On a regenerated answer: every version, and which is shown (chat-variants.ts). */
  readonly variants?: readonly Message[]
  readonly variantIndex?: number
}

export interface AgentStep {
  readonly id: string
  readonly label: string
  readonly status: 'running' | 'done' | 'failed'
  readonly summary?: string
  readonly ms?: number
}

export interface ChatState {
  readonly queueHold?: QueueHold
  readonly queueNewSend?: boolean
  readonly runId?: string | undefined
  readonly messages: readonly Message[]
  readonly busy: boolean
  /** What context the worker confirmed it used for the in-flight turn. */
  readonly usedPageText: boolean
  readonly usedImage: boolean
  /** A next step offered after an Agent run, until the user sends anything. */
  readonly suggestion?: string
}
