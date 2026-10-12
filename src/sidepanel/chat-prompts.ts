// Pure prompt selection, shared by Edit and Regenerate.
import type { ChatState } from './chat-types'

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
