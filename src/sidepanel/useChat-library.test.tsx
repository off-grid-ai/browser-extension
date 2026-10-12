// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LIBRARY_KEY } from '@shared/chat/library'
import { DELETE_CHAT_ERROR } from '@shared/desktop/chat-sync'
import { fakeDesktop, library, question, setup } from '@shared/desktop/__tests__/chat-sync-fixtures'
import { Banner } from './Banner'
import { HistoryDrawer } from './HistoryDrawer'
import { useChat, type UseChat } from './useChat'
import {
  clearChatCache,
  loadLibrary,
  onLibrarySynced,
  pullFromDesktop,
  removeChat
} from './library-store'

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      connect: () => ({
        onMessage: { addListener: () => undefined },
        onDisconnect: { addListener: () => undefined },
        postMessage: () => undefined,
        disconnect: () => undefined
      })
    },
    storage: { session: { get: async () => ({}), set: async () => undefined } }
  }
}))
vi.mock('./useActiveTab', () => ({ useActiveTab: () => ({ chat: 'panel', page: 'panel' }) }))
// Storage and worker messaging are extension boundaries. The delete uses the real sync service.
vi.mock('./library-store', () => ({
  loadLibrary: vi.fn(),
  onLibrarySynced: vi.fn(),
  pullFromDesktop: vi.fn(),
  removeChat: vi.fn(),
  retitleChat: vi.fn(),
  saveChat: vi.fn(),
  clearChatCache: vi.fn()
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let chat: UseChat

function Harness() {
  const [error, report] = useState<string | null>(null)
  chat = useChat(report)
  return (
    <>
      {error && <Banner notice={{ text: error }} />}
      <HistoryDrawer
        library={chat.library}
        activeId={chat.chatId}
        onOpen={chat.openChat}
        onDelete={chat.deleteChat}
        onRename={chat.renameChat}
        onNewChat={chat.newChat}
        onClose={() => undefined}
        onNavigate={() => undefined}
      />
    </>
  )
}

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

async function renderLibrary(title: string) {
  const row = { ...library({ id: 'a', turns: [question], at: 10 }).chats[0]!, title }
  const service = setup(
    { [LIBRARY_KEY]: { version: 2, chats: [row] } },
    fakeDesktop([{ ...row, origin: 'desktop' }])
  )
  vi.mocked(loadLibrary).mockImplementation(async () => service.mem.library())
  vi.mocked(pullFromDesktop).mockImplementation(() => service.sync.pull())
  vi.mocked(onLibrarySynced).mockReturnValue(() => undefined)
  vi.mocked(clearChatCache).mockImplementation(() => service.sync.change({ kind: 'clear' }))
  vi.mocked(removeChat).mockImplementation((id) => service.sync.change({ kind: 'remove', id }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<Harness />))
  act(() => chat.openChat('a'))
  return service
}

describe('history cache actions', () => {
  it('shows a failed live delete and keeps the active chat and title', async () => {
    const { desk, sync } = await renderLibrary('Desktop title')
    desk.link.deleteConversation = async (id) => {
      desk.deletes.push(id)
      throw new Error('offline')
    }
    await act(async () => chat.deleteChat('a'))
    expect(host.querySelector('[role="status"]')?.textContent).toContain(DELETE_CHAT_ERROR)
    expect(chat.chatId).toBe('a')
    expect(host.querySelector('button[aria-label="Delete Desktop title"]')).not.toBeNull()
    await sync.pull()
    expect(desk.deletes).toEqual(['a'])
  })

  it('clears only the displayed cache and keeps the active chat', async () => {
    const { desk, sync } = await renderLibrary('Desktop title')
    await act(async () => chat.clearCache())
    expect(chat.library.chats).toEqual([])
    expect(chat.chatId).toBe('a')
    expect(desk.deletes).toEqual([])
    expect(desk.puts).toEqual([])
    expect((await sync.pull()).library.chats[0]?.title).toBe('Desktop title')
  })

  it('shows the exact Desktop title and clears the active chat only after a successful delete', async () => {
    const title = '  Desktop title\n' + 'x'.repeat(60)
    const { desk } = await renderLibrary(title)
    const row = [...host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes(title)
    )
    expect(row).toBeDefined()
    await act(async () => chat.deleteChat('a'))
    expect(desk.deletes).toEqual(['a'])
    expect(chat.chatId).toBeNull()
    expect(chat.library.chats).toEqual([])
    expect(host.querySelector('[role="status"]')).toBeNull()
  })
})
