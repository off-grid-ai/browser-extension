// Regenerated answers kept side by side, the way Off Grid AI Desktop does it (‹ 2/3 ›).
//
// A message's own fields are always the version on screen, so history, saving, copy and
// read-aloud need no special case. `variants` holds every settled version in order and
// `variantIndex` says which one is shown; while a new version streams, its index is one past
// the end until it settles. Pure: chat-state.ts calls these from the reducer.

import type { Message } from './chat-types'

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
  if (!m || m.streaming || !version || !m.variants) {
    return messages
  }
  const next = [...messages]
  next[target.index] = { ...version, variants: m.variants, variantIndex: target.version }
  return next
}
