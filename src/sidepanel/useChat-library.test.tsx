// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIBRARY_KEY, type ChatLibrary } from '@shared/chat/library'
import { DELETE_CHAT_ERROR } from '@shared/desktop/chat-sync'
import { question } from '@shared/desktop/__tests__/chat-sync-fixtures'
import { Banner } from './Banner'
import { HistoryDrawer } from './HistoryDrawer'
import { useChat, type UseChat } from './useChat'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import {
  memoryIndexedDB,
  startDesktop
} from '../../integration-tests/fixtures/browser/worker-desktop'

// Outside the extension only: the browser (storage, tabs, runtime messages), IndexedDB (the
// bridge identity) and the desktop, which is the real bridge service on a local HTTP server.
// The panel's chat hook, library store and rpc run for real; the worker's request routing, chat
// cache and desktop link answer them for real, paired the way a person pairs.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let chat: UseChat
/** What the desktop was asked, by method. */
const asked = { put: 0, deleted: [] as string[] }
let deleteFails = false
let desk: Awaited<ReturnType<typeof startDesktop>>
let worker: { pullChats(): Promise<unknown> }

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

beforeEach(() => {
  panelBrowser.reset()
  vi.stubGlobal('indexedDB', memoryIndexedDB())
  Object.assign(asked, { put: 0, deleted: [] })
  deleteFails = false
})
afterEach(async () => {
  act(() => root?.unmount())
  host?.remove()
  vi.unstubAllGlobals()
  await desk?.close()
})

/** The cache as the browser holds it. */
async function cache(): Promise<ChatLibrary> {
  return (await panelBrowser.browser.storage.local.get(LIBRARY_KEY))[LIBRARY_KEY] as ChatLibrary
}

/** A desktop with chat "a" under `title`, a fresh worker paired to it, and the panel open on "a". */
async function renderLibrary(title: string) {
  desk = await startDesktop({
    listConversations: async () => [
      { id: 'a', title, createdAt: 1, updatedAt: 10, origin: 'desktop', turns: [question] }
    ],
    putConversation: async () => {
      asked.put += 1
    },
    deleteConversation: async (id: string) => {
      asked.deleted.push(id)
      if (deleteFails) throw new Error('offline')
    }
  })
  vi.resetModules()
  await desk.useAddress(panelBrowser.browser.storage.local)
  const { desktop } = await import('../background/desktop')
  const { handleRequest } = await import('../background/requests')
  worker = await import('../background/chats')
  await desktop.pair()
  await expect.poll(async () => (await desktop.state()).paired).toBe(true)
  panelBrowser.worker.answer = (request) => handleRequest(request)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<Harness />))
  await expect.poll(() => chat.library.chats.map((row) => row.title)).toEqual([title])
  act(() => chat.openChat('a'))
}

describe('history cache actions', () => {
  it('shows a failed live delete and keeps the active chat and title', async () => {
    await renderLibrary('Desktop title')
    deleteFails = true
    await act(async () => chat.deleteChat('a'))
    await expect
      .poll(() => host.querySelector('[role="status"]')?.textContent)
      .toContain(DELETE_CHAT_ERROR)
    expect(chat.chatId).toBe('a')
    expect(host.querySelector('button[aria-label="Delete Desktop title"]')).not.toBeNull()
    expect((await cache()).chats[0]?.id).toBe('a')
    await worker.pullChats()
    expect(asked.deleted).toEqual(['a'])
  })

  it('clears only the displayed cache and keeps the active chat', async () => {
    await renderLibrary('Desktop title')
    await act(async () => chat.clearCache())
    await expect.poll(() => chat.library.chats).toEqual([])
    expect(chat.chatId).toBe('a')
    expect((await cache()).chats).toEqual([])
    expect(asked).toEqual({ put: 0, deleted: [] })
    await worker.pullChats()
    expect((await cache()).chats[0]?.title).toBe('Desktop title')
  })

  it('shows the exact Desktop title and clears the active chat only after a successful delete', async () => {
    const title = '  Desktop title\n' + 'x'.repeat(60)
    await renderLibrary(title)
    const row = [...host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes(title)
    )
    expect(row).toBeDefined()
    await act(async () => chat.deleteChat('a'))
    await expect.poll(() => chat.chatId).toBeNull()
    expect(asked.deleted).toEqual(['a'])
    expect(chat.library.chats).toEqual([])
    expect((await cache()).chats).toEqual([])
    expect(host.querySelector('[role="status"]')).toBeNull()
  })
})
