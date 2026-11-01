// @vitest-environment jsdom
import type Browser from 'webextension-polyfill'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIBRARY_KEY, type ChatLibrary } from '@shared/chat/library'
import { DELETE_CHAT_ERROR } from '@shared/desktop/chat-sync'
import { question } from '@shared/desktop/__tests__/chat-sync-fixtures'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import {
  memoryIndexedDB,
  startDesktop
} from '../../integration-tests/fixtures/browser/worker-desktop'

// Outside the extension only: the browser (storage), IndexedDB (the bridge identity) and the
// desktop, which is the real bridge service on a local HTTP server. The worker's desktop link,
// transport and chat cache run for real, paired the way a person pairs.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

/** What the desktop was asked, by method. */
const asked = { list: 0, put: 0, deleted: [] as string[] }
let deleteFails = false
let desk: Awaited<ReturnType<typeof startDesktop>>
const fromDesktop = {
  id: 'a',
  title: 'Title from Desktop',
  createdAt: 1,
  updatedAt: 10,
  origin: 'desktop',
  turns: [question]
}

/** The browser the worker sees: each test starts a fresh worker, so a fresh browser too. */
let browser: Browser.Browser

async function worker() {
  vi.resetModules()
  browser = (await import('webextension-polyfill')).default
  await desk.useAddress(browser.storage.local)
  const { desktop } = await import('./desktop')
  const chats = await import('./chats')
  await desktop.pair()
  await expect.poll(async () => (await desktop.state()).paired).toBe(true)
  return chats
}

beforeEach(async () => {
  panelBrowser.reset()
  vi.stubGlobal('indexedDB', memoryIndexedDB())
  deleteFails = false
  desk = await startDesktop({
    listConversations: async () => {
      asked.list += 1
      return [fromDesktop]
    },
    putConversation: async () => {
      asked.put += 1
    },
    deleteConversation: async (id) => {
      asked.deleted.push(id)
      if (deleteFails) throw new Error('offline')
    }
  })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await desk.close()
})

/** The cache as the browser holds it. */
async function cache(): Promise<ChatLibrary> {
  return (await browser.storage.local.get(LIBRARY_KEY))[LIBRARY_KEY] as ChatLibrary
}

/** Pair, cache chat "a" the way the panel saves it, then forget what the desktop was asked. */
async function withCachedChat() {
  const chats = await worker()
  await chats.changeChats({ kind: 'save', id: 'a', turns: [question], at: 10 })
  Object.assign(asked, { list: 0, put: 0, deleted: [] })
  return chats
}

describe('worker cache changes', () => {
  it('returns the Desktop title after a save without uploading cached turns', async () => {
    const chats = await withCachedChat()
    const next = await chats.changeChats({ kind: 'save', id: 'a', turns: [question], at: 20 })
    expect(next.chats[0]?.title).toBe('Title from Desktop')
    expect(asked).toEqual({ list: 1, put: 0, deleted: [] })
  })

  it('waits for one live delete before returning the cleared cache entry', async () => {
    const chats = await withCachedChat()
    expect((await chats.changeChats({ kind: 'remove', id: 'a' })).chats).toEqual([])
    expect(asked).toEqual({ list: 0, put: 0, deleted: ['a'] })
    expect((await cache()).chats).toEqual([])
  })

  it('returns a failed delete to the panel and never replays it', async () => {
    const chats = await withCachedChat()
    deleteFails = true
    await expect(chats.changeChats({ kind: 'remove', id: 'a' })).rejects.toThrow(DELETE_CHAT_ERROR)
    expect((await cache()).chats[0]?.id).toBe('a')
    await chats.pullChats()
    expect(asked.deleted).toEqual(['a'])
  })

  it('clears the cache with no Desktop request', async () => {
    const chats = await withCachedChat()
    const requests = desk.requests()
    expect((await chats.changeChats({ kind: 'clear' })).chats).toEqual([])
    expect(desk.requests()).toBe(requests)
    expect(asked).toEqual({ list: 0, put: 0, deleted: [] })
  })
})
