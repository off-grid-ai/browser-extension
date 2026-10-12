// @vitest-environment jsdom
import browser from 'webextension-polyfill'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LIBRARY_KEY } from '@shared/chat/library'
import { DELETE_CHAT_ERROR } from '@shared/desktop/chat-sync'
import { library, question, setup } from '@shared/desktop/__tests__/chat-sync-fixtures'
import { desktop } from './desktop'
import { changeChats, pullChats } from './chats'

vi.mock('webextension-polyfill', () => ({
  default: { storage: { local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() } } }
}))
vi.mock('./desktop', () => ({
  desktop: {
    state: vi.fn(),
    listConversations: vi.fn(),
    putConversation: vi.fn(),
    deleteConversation: vi.fn()
  }
}))

let mem: ReturnType<typeof setup>['mem']
const row = {
  ...library({ id: 'a', turns: [question], at: 10 }).chats[0]!,
  title: 'Title from Desktop',
  origin: 'desktop' as const
}

beforeEach(() => {
  mem = setup({ [LIBRARY_KEY]: library({ id: 'a', turns: [question], at: 10 }) }).mem
  vi.mocked(browser.storage.local.get).mockImplementation(
    mem.store.get as typeof browser.storage.local.get
  )
  vi.mocked(browser.storage.local.set).mockImplementation(mem.store.set)
  vi.mocked(browser.storage.local.remove).mockImplementation(
    mem.store.remove as typeof browser.storage.local.remove
  )
  vi.mocked(desktop.state).mockResolvedValue({
    mode: 'sync',
    definitive: true,
    paired: true,
    deviceName: 'Browser',
    desktopName: 'Desktop'
  })
  vi.mocked(desktop.listConversations).mockResolvedValue([row])
  vi.mocked(desktop.deleteConversation).mockResolvedValue()
})

describe('worker cache changes', () => {
  it('returns the Desktop title after a save without uploading cached turns', async () => {
    const next = await changeChats({ kind: 'save', id: 'a', turns: [question], at: 20 })
    expect(next.chats[0]?.title).toBe(row.title)
    expect(desktop.listConversations).toHaveBeenCalledOnce()
    expect(desktop.putConversation).not.toHaveBeenCalled()
    expect(desktop.deleteConversation).not.toHaveBeenCalled()
  })

  it('waits for one live delete before returning the cleared cache entry', async () => {
    expect((await changeChats({ kind: 'remove', id: 'a' })).chats).toEqual([])
    expect(desktop.deleteConversation).toHaveBeenCalledExactlyOnceWith('a')
    expect(desktop.listConversations).not.toHaveBeenCalled()
  })

  it('returns a failed delete to the panel and never replays it', async () => {
    vi.mocked(desktop.deleteConversation).mockRejectedValue(new Error('offline'))
    await expect(changeChats({ kind: 'remove', id: 'a' })).rejects.toThrow(DELETE_CHAT_ERROR)
    expect(mem.library().chats[0]?.id).toBe('a')
    await pullChats()
    expect(desktop.deleteConversation).toHaveBeenCalledOnce()
  })

  it('clears the cache with no Desktop request', async () => {
    expect((await changeChats({ kind: 'clear' })).chats).toEqual([])
    expect(desktop.state).not.toHaveBeenCalled()
    expect(desktop.listConversations).not.toHaveBeenCalled()
    expect(desktop.putConversation).not.toHaveBeenCalled()
    expect(desktop.deleteConversation).not.toHaveBeenCalled()
  })
})
