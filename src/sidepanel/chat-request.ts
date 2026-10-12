// Desktop owns existing transcripts. Only new chats need an initial history.
import { MAX_HISTORY_TURNS, MAX_PROMPT_CHARS, MAX_TURN_CHARS } from '@shared/bridge/chat'
import type { ChatCommand } from '@shared/messaging/port'
import type { ChatState } from './chat-types'

export const LONG_PROMPT_COPY = `This message is too long to send. Shorten it to under ${MAX_PROMPT_CHARS.toLocaleString('en-US')} characters.`
export const promptTooLong = (prompt: string): boolean => prompt.length > MAX_PROMPT_CHARS

export function branchPoint(
  state: ChatState,
  index: number
): { branch: true; branchFrom?: number } {
  const user = state.messages
    .slice(0, index + 1)
    .reverse()
    .find((m) => m.role === 'user')
  return {
    branch: true,
    ...(user?.desktopTurnIndex === undefined ? {} : { branchFrom: user.desktopTurnIndex })
  }
}

type Start = Omit<Extract<ChatCommand, { type: 'start' }>, 'type'>
export function requestFor(command: Start, existing: boolean): Start {
  const { history, ...rest } = command
  return existing
    ? rest
    : {
        ...rest,
        history: (history ?? [])
          .slice(-MAX_HISTORY_TURNS)
          .map(({ role, content }) => ({ role, content: content.slice(0, MAX_TURN_CHARS) }))
      }
}
