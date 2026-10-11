import { MAX_HISTORY_TURNS, type ChatRead } from '../bridge/chat'
import type { PersistedTurn } from '../chat/persisted'

/** A full read window has no offset. Use Desktop's indexed conversation rows when available. */
export function promptIndex(read: ChatRead, turns?: readonly PersistedTurn[]): number | undefined {
  const history = read.history
  if (!history) {
    return undefined
  }
  if (history.length < MAX_HISTORY_TURNS) {
    return history.length
  }
  // Match the prompt and its preceding stored row. Repeated matches are ambiguous.
  const tail = history.at(-1)
  const candidates = (turns ?? []).filter((t, i) => {
    const previous = turns?.[i - 1]
    return (
      t.role === 'user' &&
      t.content === read.prompt &&
      previous?.role === tail?.role &&
      previous?.content === tail?.content
    )
  })
  return candidates.length === 1 ? candidates[0]?.desktopTurnIndex : undefined
}
