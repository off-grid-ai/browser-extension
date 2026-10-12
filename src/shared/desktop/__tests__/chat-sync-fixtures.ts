import { LIBRARY_KEY, parseLibrary, type ChatLibrary } from '../../chat/library'
import type { PersistedTurn } from '../../chat/persisted'
import { exclusive, type Exclusive } from '../../storage/lock'
import type { DesktopConversation } from '../link'
import { ORIGINS_KEY } from '../merge'
import { createChatSync, type ChatStore } from '../chat-sync'

export const question: PersistedTurn = { role: 'user', content: 'What is synthetic data?' }
export const answer: PersistedTurn = { role: 'assistant', content: 'Data made up for tests.' }

export const library = (...chats: Array<{ id: string; turns: PersistedTurn[]; at: number }>) => ({
  version: 2 as const,
  chats: chats.map((c) => ({
    id: c.id,
    title: c.id,
    createdAt: 1,
    updatedAt: c.at,
    turns: c.turns
  }))
})

/** browser.storage.local in memory. */
function memoryStore(initial: Record<string, unknown>) {
  const data = new Map(Object.entries(structuredClone(initial)))
  const store: ChatStore = {
    async get(keys) {
      const snapshot = Object.fromEntries(
        keys.filter((k) => data.has(k)).map((k) => [k, structuredClone(data.get(k))])
      )
      return snapshot
    },
    async remove(keys) {
      keys.forEach((key) => data.delete(key))
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) {
        data.set(k, structuredClone(v))
      }
    }
  }
  return {
    store,
    library: (): ChatLibrary => parseLibrary(data.get(LIBRARY_KEY)),
    origins: () => data.get(ORIGINS_KEY),
    /** Everything stored but the library, to carry into a later setup. */
    raw: () => Object.fromEntries([...data].filter(([k]) => k !== LIBRARY_KEY))
  }
}

export function fakeDesktop(remote: DesktopConversation[] = [], paired = true) {
  const puts: DesktopConversation[] = []
  const deletes: string[] = []
  let beforeList: () => void | Promise<void> = () => undefined
  return {
    puts,
    deletes,
    onList: (f: () => void | Promise<void>) => (beforeList = f),
    link: {
      state: async () => ({
        mode: 'sync' as const,
        definitive: true,
        paired,
        deviceName: 'b',
        desktopName: 'D'
      }),
      listConversations: async () => {
        await beforeList()
        return remote
      },
      putConversation: async (c: DesktopConversation) => void puts.push(c),
      deleteConversation: async (id: string) => void deletes.push(id)
    }
  }
}

export function setup(
  initial: Record<string, unknown>,
  desk = fakeDesktop(),
  lock: Exclusive = exclusive()
) {
  const mem = memoryStore(initial)
  return { mem, desk, sync: createChatSync({ store: mem.store, desktop: desk.link, lock }) }
}
