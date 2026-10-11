// Regenerated answers kept side by side, the way Off Grid AI Desktop does it (‹ 2/3 ›).
//
// A message's own fields are always the version on screen, so history, saving, copy and
// read-aloud need no special case. `variants` holds every settled version in order and
// `variantIndex` says which one is shown; while a new version streams, its index is one past
// the end until it settles. Pure: chat-state.ts calls these from the reducer.

import type { ChatState, Message } from './chat-types'

/** Keep Desktop's branch reference with the answer, including when it becomes a version. */
export function withDesktopConversation(
  state: ChatState,
  desktopConversationId: string,
  promptIndex?: number
): ChatState {
  return {
    ...state,
    messages: state.messages.map((message, index) =>
      message.role === 'user' && index === state.messages.length - 2 && promptIndex !== undefined
        ? { ...message, desktopTurnIndex: promptIndex }
        : message.role === 'assistant' && (message.streaming || !message.desktopConversationId)
          ? { ...message, desktopConversationId }
          : message
    )
  }
}

/** A version, without the bookkeeping that belongs to the message. */
function strip(m: Message): Message {
  const { variants: _v, variantIndex: _i, streaming: _s, ...rest } = m
  return rest
}

/** The streaming answer that replaces `answer` on Regenerate, keeping every earlier version. */
export function nextVersion(answer: Message, at: number | undefined): Message {
  const all = answer.variants ?? [strip(answer)]
  return {
    role: 'assistant',
    content: '',
    streaming: true,
    ...(at === undefined ? {} : { createdAt: at }),
    variants: all,
    variantIndex: all.length
  }
}

/** Record a version that just settled, so it can be shown again later. */
export function settleVersions(messages: readonly Message[]): Message[] {
  return messages.map((m) => {
    if (m.streaming || !m.variants || m.variantIndex !== m.variants.length) {
      return m
    }
    return { ...m, variants: [...m.variants, strip(m)] }
  })
}

/** Show another version of the answer at `index`. Out of range or mid-stream is a no-op. */
export function showVersion(
  messages: readonly Message[],
  target: { readonly index: number; readonly version: number }
): readonly Message[] {
  const m = messages[target.index]
  const version = m?.variants?.[target.version]
  if (!m || m.streaming || !version || !m.variants || m.variantIndex === target.version) {
    return messages
  }
  // Later replies belong to the previously selected answer.
  const next = messages.slice(0, target.index + 1)
  next[target.index] = { ...version, variants: m.variants, variantIndex: target.version }
  return next
}

/** Terminal Desktop events arrive after it stores the assistant row. */
export function savedIndexes(
  messages: readonly Message[],
  previous: readonly Message[]
): readonly Message[] {
  return messages.map((m, i) => {
    const user = messages[i - 1]
    return m.role === 'assistant' &&
      previous[i]?.streaming &&
      m.desktopConversationId !== undefined &&
      !m.streaming &&
      m.desktopTurnIndex === undefined &&
      user?.desktopTurnIndex !== undefined
      ? { ...m, desktopTurnIndex: user.desktopTurnIndex + 1 }
      : m
  })
}
