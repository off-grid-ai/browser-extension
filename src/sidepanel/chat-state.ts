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

import type { ChatEvent, HistoryTurn } from '@shared/messaging/port'
import type { PersistedTurn } from '@shared/chat/persisted'
import { nextVersion, settleVersions, showVersion } from './chat-variants'
import type { AgentStep, ChatState, Message } from './chat-types'

export type { AgentStep, ChatState, Message } from './chat-types'

export const initialState: ChatState = {
  messages: [],
  busy: false,
  usedPageText: false,
  usedImage: false
}

export { historyFor, IMAGE_PLACEHOLDER, transcriptFor } from './chat-history'

export type ChatAction =
  | { type: 'send'; prompt: string; at?: number }
  | { type: 'restore'; turns: readonly (HistoryTurn | PersistedTurn)[] }
  | { type: 'event'; event: ChatEvent; at?: number }
  | { type: 'disconnected' }
  | { type: 'clear' }
  /** Drop an exchange (by its answer's index, the last by default) and everything after it. */
  | { type: 'retract'; index?: number }
  /** Ask an answer's question again (the last by default), keeping it as an earlier version. */
  | { type: 'again'; at?: number; index?: number }
  /** Show another version of the answer at `index`. */
  | { type: 'show'; index: number; version: number }
  /** Drop the user message at `index` and everything after it: Edit and Resend ask from there. */
  | { type: 'rewind'; index: number }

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
        ...withoutSuggestion(state),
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
        messages: action.turns.map(restored)
      }

    case 'event': {
      if (action.event.type === 'identity') return state
      if (action.event.type === 'resume') return resume(state, action.event, action.at)
      const next = applyEvent(state, action.event, action.at)
      return next.busy ? next : { ...next, messages: settleVersions(next.messages) }
    }

    case 'disconnected':
      // The worker died or the port closed mid-stream. Close out the open turn so the UI
      // does not sit on a spinner forever.
      return {
        ...state,
        busy: false,
        messages: settleVersions(
          state.messages.map((m) =>
            m.streaming
              ? { ...m, streaming: false, error: 'The connection to Off Grid AI Desktop dropped.' }
              : m
          )
        )
      }

    case 'clear':
      return initialState

    case 'retract':
      return state.busy ? state : { ...state, messages: dropExchange(state.messages, action.index) }

    case 'again':
      return again(state, action.at, action.index)

    case 'show':
      return state.busy ? state : { ...state, messages: showVersion(state.messages, action) }

    case 'rewind':
      return rewind(state, action.index)

    default:
      return state
  }
}

/** Back to before the user message at `index`, so it can be asked again in place. */
function rewind(state: ChatState, index: number): ChatState {
  return state.busy || state.messages[index]?.role !== 'user'
    ? state
    : { ...state, messages: state.messages.slice(0, index) }
}

/** A stored turn back as a message, with what it showed: image, thinking, steps, timing. */
function restored(t: HistoryTurn | PersistedTurn): Message {
  const { role, content, ...shown } = t as PersistedTurn
  return { role, content, ...shown }
}

function withoutSuggestion(state: ChatState): ChatState {
  const { suggestion: _gone, ...rest } = state
  return rest
}

function again(state: ChatState, at: number | undefined, index?: number): ChatState {
  const target = index ?? state.messages.length - 1
  const answer = state.messages[target]
  if (state.busy || answer?.role !== 'assistant') {
    return state
  }
  return {
    ...withoutSuggestion(state),
    busy: true,
    usedPageText: false,
    usedImage: false,
    // Everything after this answer goes, as in the desktop: the new version answers anew.
    messages: [...state.messages.slice(0, target), nextVersion(answer, at)]
  }
}

function dropExchange(messages: readonly Message[], answerIndex?: number): Message[] {
  const from = (answerIndex ?? messages.length) - 1
  for (let i = from; i >= 0; i--) {
    if (messages[i]?.role === 'user') {
      return messages.slice(0, i)
    }
  }
  return [...messages]
}

/** The question behind the answer at `index`: what Regenerate on it asks again. */
export function promptFor(state: ChatState, index: number): string | null {
  if (state.messages[index]?.role !== 'assistant') {
    return null
  }
  for (let i = index - 1; i >= 0; i--) {
    const m = state.messages[i]
    if (m?.role === 'user') {
      return m.content
    }
  }
  return null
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

/** How a turn ends on an error event: a stop keeps what arrived and is not an error. */
function ended(m: Message, event: Extract<ChatEvent, { type: 'error' }>): Message {
  return event.kind === 'aborted'
    ? { ...m, streaming: false, stopped: true }
    : { ...m, streaming: false, error: event.message }
}

/** A task's step screens kept per turn, at most: the newest. */
export const MAX_FRAMES = 40

const onStreaming = (state: ChatState, change: (m: Message) => Message): ChatState => ({
  ...state,
  messages: state.messages.map((m) => (m.streaming ? change(m) : m))
})

function applyEvent(
  state: ChatState,
  event: Exclude<ChatEvent, { type: 'identity' | 'resume' }>,
  at?: number
): ChatState {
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
      return onStreaming(state, (m) => ({ ...m, image: event.dataUrl }))

    case 'task':
      return onStreaming(state, (m) => ({ ...m, task: event.task }))

    case 'suggest':
      // Only once the turn is over and nothing else was asked meanwhile.
      return state.busy ? state : { ...state, suggestion: event.text }

    case 'taskFrame':
      return onStreaming(state, (m) => ({
        ...m,
        frames: [...(m.frames ?? []), event.frame].slice(-MAX_FRAMES)
      }))

    case 'error':
      return {
        ...state,
        busy: false,
        messages: state.messages.map((m) => (m.streaming ? ended(m, event) : m))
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

function resume(
  _state: ChatState,
  event: Extract<ChatEvent, { type: 'resume' }>,
  at?: number
): ChatState {
  return reduce(reduce(initialState, { type: 'restore', turns: event.history }), {
    type: 'send',
    prompt: event.prompt,
    ...(at === undefined ? {} : { at })
  })
}
