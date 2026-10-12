import { conversationPage } from '../../integration-tests/fixtures/desktop/conversation-pages'
// Desktop keeps its transcript independently of the browser's bounded display cache.
import { parseConversation } from '../../src/shared/desktop/merge'
import { fromPersisted } from '../../src/shared/chat/persisted'
import type { DesktopConversation } from '../../src/shared/desktop/link'
import type { StubChats } from '../../integration-tests/fixtures/desktop/stub-chats'

export function createDesktopConversations(seed: readonly DesktopConversation[]): StubChats {
  const rows = new Map(seed.map((row) => [row.id, row]))
  return {
    list: async () =>
      [...rows.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((row) => ({
          ...row,
          turns: row.turns.map((turn, desktopTurnIndex) => ({ ...turn, desktopTurnIndex }))
        })),
    page: async (params) => conversationPage([...rows.values()], params),
    put: async (row) => {
      rows.set(row.id, structuredClone(row))
    },
    remove: async (id) => {
      rows.delete(id)
    }
  }
}

/** Validate browser writes separately from Desktop's own transcript storage. */
export async function putDesktopConversation(chats: StubChats, raw: unknown): Promise<void> {
  const row = parseConversation(raw)
  const turns = fromPersisted({ version: 1, turns: (raw as DesktopConversation | null)?.turns })
  if (!row || !turns) {
    throw new Error('invalid')
  }
  await chats.put({ ...row, turns })
}
