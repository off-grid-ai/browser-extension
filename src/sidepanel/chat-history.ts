// The settled transcript, two ways: what the model is told (historyFor) and what is saved
// (transcriptFor). Pure; chat-state.ts re-exports both.

import type { ChatEvent, HistoryTurn } from '@shared/messaging/port'
import type { PersistedTurn } from '@shared/chat/persisted'
import type { ChatState, Message } from './chat-types'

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
    const emptyAssistant = m.role === 'assistant' && m.content.length === 0
    if (emptyAssistant && m.image) {
      out.push(
        keepImages
          ? { role: 'assistant', content: '', image: m.image, ...details(m) }
          : { role: 'assistant', content: IMAGE_PLACEHOLDER }
      )
      continue
    }
    if (emptyAssistant) {
      // Drop the orphaned user turn that precedes it too: a user turn with no answer
      // replayed as history reads to the model as a question it already declined.
      out.pop()
      continue
    }
    out.push({ role: m.role, content: m.content, ...(keepImages ? details(m) : {}) })
  }

  // Never end on a user turn. Skipping a streaming assistant above leaves its question
  // dangling, and replaying that alongside the new prompt sends two consecutive user
  // messages — a sequence some runtimes reject and none handle well.
  if (out.at(-1)?.role === 'user') {
    out.pop()
  }
  return out
}

/** What is stored for display only: thinking, steps, timing, chips. The model never sees it. */
function details(m: Message): Partial<PersistedTurn> {
  return {
    ...(m.desktopTurnIndex === undefined ? {} : { desktopTurnIndex: m.desktopTurnIndex }),
    ...(m.desktopId === undefined ? {} : { desktopId: m.desktopId }),
    ...(m.desktopVersions === undefined ? {} : { desktopVersions: m.desktopVersions }),
    ...(m.reasoning ? { reasoning: m.reasoning } : {}),
    ...(m.steps?.length ? { steps: m.steps } : {}),
    ...(m.createdAt !== undefined ? { createdAt: m.createdAt } : {}),
    ...(m.generationMs !== undefined ? { generationMs: m.generationMs } : {}),
    ...(m.metrics ? { metrics: m.metrics } : {}),
    ...(m.context ? { context: m.context } : {}),
    ...(m.stopped ? { stopped: true } : {}),
    // The task row is kept; its step screens are not (memory only).
    ...(m.task ? { task: m.task } : {})
  }
}

/** The settled turns to replay to the model on the next request. */
export function historyFor(state: ChatState): HistoryTurn[] {
  return settledTurns(state, false)
}

/** The settled transcript to store, generated images included. */
export function transcriptFor(state: ChatState): PersistedTurn[] {
  return settledTurns(state, true)
}

/** Read history is a bounded window ending just before the current prompt. */
export function resumedTurns(event: Extract<ChatEvent, { type: 'resume' }>): PersistedTurn[] {
  return event.history.map((t, i) => ({
    ...t,
    ...(event.promptIndex === undefined
      ? {}
      : { desktopTurnIndex: event.promptIndex - event.history.length + i })
  }))
}
