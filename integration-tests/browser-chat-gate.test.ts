import { afterEach, expect, it, vi } from 'vitest'
import { FREE, desktopFeatures } from '../e2e/fixtures/desktop-bridge'
import { parseFeatures } from '../src/shared/desktop/wire'
import { runDesktopChat } from '../src/background/agent'

const boundary = vi.hoisted(() => {
  vi.stubGlobal('navigator', {})
  return { state: vi.fn(), rpc: vi.fn(), storage: new Map<string, unknown>() }
})
vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      session: {
        get: async (key: string) => ({ [key]: boundary.storage.get(key) }),
        set: async (values: Record<string, unknown>) => {
          Object.entries(values).forEach(([key, value]) => boundary.storage.set(key, value))
        }
      }
    }
  }
}))
vi.mock('../src/background/desktop', async () => {
  const { chatLink } = await import('../src/shared/desktop/chat-link')
  return { desktop: { ...chatLink(boundary.rpc), state: boundary.state } }
})
vi.mock('../src/background/browser-tasks', async () => {
  const { createTabOffer } = await import('../src/shared/bridge/start-tab')
  return {
    tabOffer: createTabOffer(Date.now),
    holdLinkFor: async (work: () => Promise<void>) => work()
  }
})
vi.mock('../src/background/task-tab', async () => {
  const { createFrameLog } = await import('../src/shared/agent/frame-log')
  return { frameLog: createFrameLog(), showTaskTab: vi.fn(), releaseTaskTabs: vi.fn() }
})
afterEach(() => vi.unstubAllGlobals())

it('blocks a Free Desktop stub state before any chat bridge or network call', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  boundary.state.mockResolvedValue({
    mode: 'sync',
    definitive: true,
    paired: true,
    deviceName: 'Browser',
    desktopName: 'Desktop',
    features: parseFeatures(desktopFeatures(FREE, 'default_browser'))
  })
  const send = vi.fn()
  await runDesktopChat(
    { type: 'start', runId: 'run00001', conversationId: 'chat0001', prompt: 'Demo', model: 'demo' },
    new AbortController(),
    send
  )
  expect(boundary.state).toHaveBeenCalledOnce()
  expect(boundary.rpc).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  expect(boundary.storage.size).toBe(0)
  expect(send).toHaveBeenCalledExactlyOnceWith(
    {
      type: 'error',
      kind: 'desktop',
      message: 'Update Off Grid AI Desktop to chat from the browser.'
    },
    'run00001'
  )
})
