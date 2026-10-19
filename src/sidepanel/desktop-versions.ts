// Versions Desktop keeps for a turn (a retry or an edit anywhere, on any device). Choosing one is
// Desktop's choice: it shows that version with the turns that followed it, and the chat is shown
// again as Desktop now has it. This session's own regenerations stay in memory (chat-variants.ts).
import type { StoredChat } from '@shared/chat/library'
import type { ChatSessions } from './chat-sessions'
import type { Message } from './chat-types'
import { rpc } from './rpc'

/** Step to `version` of a turn Desktop keeps versions of. False when the turn has none there. */
export function showDesktopVersion(input: {
  readonly chatId: string | null
  readonly message: Message | undefined
  readonly version: number
  readonly tab: string
  readonly sessions: Pick<ChatSessions, 'open'>
  readonly report: (message: string) => void
}): boolean {
  const { chatId, message } = input
  if (!chatId || !message || message.variants || !message.desktopVersions || !message.desktopId) {
    return false
  }
  void rpc<StoredChat | null>({
    type: 'chats.selectVersion',
    id: chatId,
    messageId: message.desktopId,
    direction: input.version > message.desktopVersions.index ? 1 : -1
  })
    .then((row) => {
      if (row) {
        input.sessions.open(input.tab, row)
      }
    })
    .catch((error: Error) => input.report(error.message))
  return true
}

/** Show `version` of the turn at `index`: Desktop's versions there, this session's in memory. */
export function showVersionOf(input: {
  readonly chatId: string | null
  readonly state: { readonly messages: readonly Message[] }
  readonly index: number
  readonly version: number
  readonly tab: string
  readonly sessions: Pick<ChatSessions, 'open' | 'edit'>
  readonly report: (message: string) => void
}): void {
  const message = input.state.messages[input.index]
  if (!showDesktopVersion({ ...input, message })) {
    input.sessions.edit(input.tab, { type: 'show', index: input.index, version: input.version })
  }
}
