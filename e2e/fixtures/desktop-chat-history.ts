import { MAX_TURN_CHARS, type ChatStart } from '../../src/shared/bridge/chat'
import type { DesktopConversation } from '../../src/shared/desktop/link'

export function storedHistory(input: ChatStart, prior?: DesktopConversation) {
  if (!prior) {
    return input.history ?? []
  }
  const stored = prior.turns
  if (input.branchFrom !== undefined) {
    if (input.branchFrom > stored.length) {
      throw new Error('This chat changed in Desktop. Open it again before you send.')
    }
    if (input.branchFrom < stored.length) {
      input.conversationId = crypto.randomUUID()
    }
    return stored.slice(0, input.branchFrom)
  }
  if (input.branch && input.history) {
    const requested = input.history
    const reverseIndex = [...stored]
      .reverse()
      .findIndex((_turn, reverse) =>
        requested.every(
          (t, j) =>
            stored[stored.length - 1 - reverse + j]?.role === t.role &&
            stored[stored.length - 1 - reverse + j]?.content.slice(0, MAX_TURN_CHARS) === t.content
        )
      )
    const start = reverseIndex < 0 ? -1 : stored.length - 1 - reverseIndex
    if (requested.length && start < 0) {
      throw new Error('This chat changed in Desktop. Open it again before you send.')
    }
    const keep = requested.length ? start + requested.length : 0
    if (!requested.length || keep < stored.length) {
      input.conversationId = crypto.randomUUID()
    }
    return stored.slice(0, keep)
  }
  return stored
}
