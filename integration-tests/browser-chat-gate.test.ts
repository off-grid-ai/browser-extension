// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Browser from 'webextension-polyfill'
import { FREE, desktopFeatures } from '../e2e/fixtures/desktop-bridge'
import { panelBrowser } from './fixtures/browser/panel-browser'
import { memoryIndexedDB, startDesktop } from './fixtures/browser/worker-desktop'

// Outside the extension only: the browser, IndexedDB and a Free desktop, which is the real
// bridge service on a local HTTP server. The worker's chat entry, desktop link and run
// bookkeeping run for real, paired the way a person pairs.
vi.mock('webextension-polyfill', async () => ({
  default: (await import('./fixtures/browser/panel-browser')).panelBrowser.browser
}))

const chats: unknown[] = []
let desk: Awaited<ReturnType<typeof startDesktop>>
beforeEach(async () => {
  panelBrowser.reset()
  vi.stubGlobal('indexedDB', memoryIndexedDB())
  desk = await startDesktop({
    features: () => desktopFeatures(FREE, 'default_browser'),
    chat: async (request) => {
      chats.push(request)
      return {}
    }
  })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await desk.close()
})

it('blocks a Free Desktop before any chat request or saved run', async () => {
  vi.resetModules()
  const browser = (await import('webextension-polyfill')).default as Browser.Browser
  await desk.useAddress(browser.storage.local)
  const { desktop } = await import('../src/background/desktop')
  await desktop.pair()
  await expect.poll(async () => (await desktop.state()).paired).toBe(true)
  const { runDesktopChat } = await import('../src/background/agent')

  const sent: unknown[][] = []
  await runDesktopChat(
    { type: 'start', runId: 'run00001', conversationId: 'chat0001', prompt: 'Demo', model: 'demo' },
    new AbortController(),
    (...frame) => void sent.push(frame)
  )
  expect(sent).toEqual([
    [
      {
        type: 'error',
        kind: 'desktop',
        message: 'Update Off Grid AI Desktop to chat from the browser.'
      },
      'run00001'
    ]
  ])
  expect(chats).toEqual([])
  expect(await browser.storage.session.get(null)).toEqual({})
})
