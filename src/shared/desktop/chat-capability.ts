import type { LinkState } from './link'
import { ERROR_COPY } from './desktop-errors'

/** The browser chat protocol must include branching and task controls. Pure. */
export function browserChatError(state: LinkState): string | undefined {
  return (state.features?.browserChat ?? 0) >= 2 ? undefined : ERROR_COPY.browser_chat_required
}
