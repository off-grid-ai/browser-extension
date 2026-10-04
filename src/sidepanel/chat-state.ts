// Chat transcript state — the pure half of the side panel.
//
// Deliberately in its own module with NO `browser` import. webextension-polyfill throws on
// load outside an extension context, so a reducer living next to it is untestable in
// vitest — which is exactly the trap CLAUDE.md's "keep logic pure and extension-free" rule
// exists to prevent. The hook that owns the port lives in useChat.ts and imports this.
//
// The reducer is where every ORDERING question lives (a delta arriving after an error, a
// done with no deltas, a cancel racing the first token), and those are the cases a render
// test would never cover.

import type { GenerationMetrics } from '@shared/gateway/sse'
import type { ChatEvent, HistoryTurn } from '@shared/messaging/port'
import type { PersistedTurn } from '@shared/chat/persisted'

export interface Message {
  readonly role: 'user' | 'assistant'
  readonly content: string
  /** Set when this assistant turn ended in a failure. */
  readonly error?: string
  /** True while tokens are still arriving for this turn. */
  readonly streaming?: boolean
  /** On an assistant turn: the model's reasoning, shown collapsed under "Thought process". */
  readonly reasoning?: string
  /** On an assistant turn: the agent's steps, in order. */
  readonly steps?: readonly AgentStep[]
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
}

export interface AgentStep {
  readonly id: string
  readonly label: string
  readonly status: 'running' | 'done' | 'failed'
  readonly summary?: string
  readonly ms?: number
}

export interface ChatState {
  readonly messages: readonly Message[]
  readonly busy: boolean
  /** What context the worker confirmed it used for the in-flight turn. */
  readonly usedPageText: boolean
  readonly usedImage: boolean
}

export const initialState: ChatState = {
  messages: [],
  busy: false,
  usedPageText: false,
  usedImage: false
}

/** What the model is told about a generated-image turn in place of the image. */
export const IMAGE_PLACEHOLDER = '[Generated an image for the request above.]'

/**
 * Settled turns, in order, with failed exchanges removed.
 *
 * Excludes the turn currently streaming (it has no complete content yet) and any turn that
 * ended in an error with nothing to show. Empty assistant turns are dropped rather than sent
 * as blank content, which some runtimes reject.
 *
 * `keepImages` decides who the list is for: the MODEL never sees pixels, so a generated-image
 * turn becomes a text placeholder; STORAGE keeps the image so a reopened chat shows it.
 */
function settledTurns(state: ChatState, keepImages: boolean): PersistedTurn[] {
  const out: PersistedTurn[] = []
  for (const m of state.messages) {
    if (m.streaming) {
      continue
    }
    if (m.role === 'assistant' && m.content.length === 0) {
      if (m.image) {
        out.push(
          keepImages
            ? { role: 'assistant', content: '', image: m.image }
            : { role: 'assistant', content: IMAGE_PLACEHOLDER }
        )
        continue
      }
      // Drop the orphaned user turn that precedes it too: a user turn with no answer
      // replayed as history reads to the model as a question it already declined.
      out.pop()
      continue
    }
    out.push({ role: m.role, content: m.content })
  }

  // Never end on a user turn. Skipping a streaming assistant above leaves its question
  // dangling, and replaying that alongside the new prompt sends two consecutive user
  // messages — a sequence some runtimes reject and none handle well.
  if (out.at(-1)?.role === 'user') {
    out.pop()
  }
  return out
}

/** The settled turns to replay to the model on the next request. */
export function historyFor(state: ChatState): HistoryTurn[] {
  return settledTurns(state, false)
}

/** The settled transcript to store, generated images included. */
export function transcriptFor(state: ChatState): PersistedTurn[] {
  return settledTurns(state, true)
}

export type ChatAction =
  | { type: 'send'; prompt: string; at?: number }
  | { type: 'restore'; turns: readonly (HistoryTurn | PersistedTurn)[] }
  | { type: 'event'; event: ChatEvent; at?: number }
  | { type: 'disconnected' }
  | { type: 'clear' }
  /** Drop the last exchange (question and answer), so it can be asked again. */
  | { type: 'retract' }

/**
 * Fold an action into state.
 *
 * Exported and tested directly. The invariant it protects: there is at most one streaming
 * assistant message, and it is always the last one.
 */
export function reduce(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'send':
      return {
        ...state,
        busy: true,
        usedPageText: false,
        usedImage: false,
        messages: [
          ...state.messages,
          { role: 'user', content: action.prompt, ...stamp(action.at) },
          { role: 'assistant', content: '', streaming: true, ...stamp(action.at) }
        ]
      }

    case 'restore':
      // Restored turns are always settled — nothing was streaming when the panel closed.
      return {
        ...initialState,
        messages: action.turns.map((t) => ({
          role: t.role,
          content: t.content,
          ...((t as PersistedTurn).image ? { image: (t as PersistedTurn).image as string } : {})
        }))
      }

    case 'event':
      return applyEvent(state, action.event, action.at)

    case 'disconnected':
      // The worker died or the port closed mid-stream. Close out the open turn so the UI
      // does not sit on a spinner forever.
      return {
        ...state,
        busy: false,
        messages: state.messages.map((m) =>
          m.streaming
            ? { ...m, streaming: false, error: 'The connection to Off Grid AI Desktop dropped.' }
            : m
        )
      }

    case 'clear':
      return initialState

    case 'retract':
      return state.busy ? state : { ...state, messages: dropLastExchange(state.messages) }

    default:
      return state
  }
}

function dropLastExchange(messages: readonly Message[]): Message[] {
  let lastUser = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'user') {
      lastUser = i
      break
    }
  }
  return lastUser === -1 ? [...messages] : messages.slice(0, lastUser)
}

/** The question behind the last answer: what Regenerate asks again. */
export function lastPrompt(state: ChatState): string | null {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i]
    if (m?.role === 'user') {
      return m.content
    }
  }
  return null
}

const stamp = (at: number | undefined) => (at === undefined ? {} : { createdAt: at })

/** The finished turn's duration and server metrics, onto the streaming message. */
function finish(messages: readonly Message[], event: ChatEvent, at: number | undefined) {
  return messages.map((m) => {
    if (!m.streaming) {
      return m
    }
    const took = at !== undefined && m.createdAt !== undefined ? at - m.createdAt : undefined
    return {
      ...m,
      ...(took !== undefined && took >= 0 ? { generationMs: took } : {}),
      ...(event.type === 'done' && event.metrics ? { metrics: event.metrics } : {})
    }
  })
}

function applyEvent(state: ChatState, event: ChatEvent, at?: number): ChatState {
  switch (event.type) {
    case 'accepted':
      return {
        ...state,
        usedPageText: event.usedPageText,
        usedImage: event.usedImage,
        messages: tagLastUser(state.messages, { page: event.usedPageText, image: event.usedImage })
      }

    case 'delta': {
      if (event.content.length === 0 && event.reasoning.length === 0) {
        return state
      }
      // Reasoning is kept, not dropped: a thinking model (Qwen, Gemma) can reason for a long
      // time before its first visible token, and showing nothing for that whole stretch read as
      // "the extension does not work".
      return {
        ...state,
        messages: appendToStreaming(state.messages, event.content, event.reasoning)
      }
    }

    case 'done':
      return { ...state, busy: false, messages: settle(finish(state.messages, event, at)) }

    case 'step':
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.streaming ? { ...m, steps: upsertStep(m.steps, event) } : m
        )
      }

    case 'image':
      return {
        ...state,
        messages: state.messages.map((m) => (m.streaming ? { ...m, image: event.dataUrl } : m))
      }

    case 'error':
      return {
        ...state,
        busy: false,
        messages: state.messages.map((m) =>
          m.streaming ? { ...m, streaming: false, error: event.message } : m
        )
      }

    default:
      return state
  }
}

function upsertStep(steps: readonly AgentStep[] | undefined, step: AgentStep): AgentStep[] {
  const next: AgentStep = {
    id: step.id,
    label: step.label,
    status: step.status,
    ...(step.summary ? { summary: step.summary } : {}),
    ...(step.ms !== undefined ? { ms: step.ms } : {})
  }
  const list = steps ?? []
  return list.some((s) => s.id === step.id)
    ? list.map((s) => (s.id === step.id ? next : s))
    : [...list, next]
}

function tagLastUser(
  messages: readonly Message[],
  context: NonNullable<Message['context']>
): Message[] {
  const next = [...messages]
  for (let i = next.length - 1; i >= 0; i--) {
    const m = next[i]
    if (m?.role === 'user') {
      next[i] = { ...m, context }
      break
    }
  }
  return next
}

function appendToStreaming(
  messages: readonly Message[],
  content: string,
  reasoning = ''
): Message[] {
  const index = messages.findIndex((m) => m.streaming)
  if (index === -1) {
    // A delta with no open turn means the worker is streaming a response we did not ask
    // for, or state was cleared underneath it. Dropping it is correct; inventing a turn
    // would put text on screen the user never requested.
    return [...messages]
  }
  const next = [...messages]
  const target = next[index]
  if (target) {
    const thought = (target.reasoning ?? '') + reasoning
    next[index] = {
      ...target,
      content: target.content + content,
      streaming: true,
      ...(thought ? { reasoning: thought } : {})
    }
  }
  return next
}

function settle(messages: readonly Message[]): Message[] {
  return messages.map((m) => (m.streaming ? { ...m, streaming: false } : m))
}
