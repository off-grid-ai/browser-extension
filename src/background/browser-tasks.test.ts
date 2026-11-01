import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Browser from 'webextension-polyfill'
import { PRO, desktopFeatures } from '../../e2e/fixtures/desktop-bridge'
import { FOREIGN_FRAME_REFUSAL } from '@shared/bridge/debugger-tabs'
import { EXTENSION_ID, panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'
import { fakeDebugger } from '../../integration-tests/fixtures/browser/chrome-debugger'
import {
  memoryIndexedDB,
  startLiveDesktop
} from '../../integration-tests/fixtures/browser/worker-desktop'

// Outside the extension only: the browser, Chrome's debugger, IndexedDB and a Pro desktop that
// drives this browser's tabs over the real sealed live socket. The worker's browser-tasks,
// task-tab and debugger code run for real, paired the way a person pairs.
// The worker names this browser from navigator.userAgent when it loads. Node's navigator names
// Node, not a browser, so the test gives it the one a Chromium browser has.
vi.hoisted(() => {
  vi.stubGlobal('navigator', {
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
  })
})

vi.mock('webextension-polyfill', async () => ({
  default: (await import('../../integration-tests/fixtures/browser/panel-browser')).panelBrowser
    .browser
}))

let desk: Awaited<ReturnType<typeof startLiveDesktop>>
let chrome: ReturnType<typeof fakeDebugger>
beforeEach(async () => {
  panelBrowser.reset()
  vi.stubGlobal('indexedDB', memoryIndexedDB())
  chrome = fakeDebugger()
  vi.stubGlobal('chrome', { debugger: chrome.api })
  desk = await startLiveDesktop(desktopFeatures(PRO, 'default_browser'))
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await desk.close()
})

/** Pair a fresh worker, open the live link, and hand back the desktop's end of it. */
async function linkedDesktop() {
  vi.resetModules()
  const browser = panelBrowser.browser as unknown as Browser.Browser
  await desk.useAddress(browser.storage.local)
  const { desktop } = await import('./desktop')
  await desktop.pair()
  await expect.poll(async () => (await desktop.state()).paired).toBe(true)
  // Settings > Tasks > Web Use > Browser: Default browser, as the person picks it in the panel.
  await desktop.setSettings('tasks', { web: { browserTarget: 'default_browser' } })
  const tasks = await import('./browser-tasks')
  await tasks.syncBrowserTasks()
  const side = await desk.bridge.browser()
  const { tabId } = (await side.request('tab.create', { url: 'https://shop.example/' })) as {
    tabId: number
  }
  return { side, tabId, page: panelBrowser.page }
}

describe("the worker's debugger", () => {
  it("clears other extensions' frames with its own id, then attaches when Chrome refuses", async () => {
    const { side, tabId, page } = await linkedDesktop()
    chrome.state.refusals = [FOREIGN_FRAME_REFUSAL]
    page.script = () => [{ result: 1 }]
    await side.request('cdp.attach', { tabId })
    expect(chrome.state.attached.has(tabId)).toBe(true)
    // The frame cleaner ran in the tab and was told which extension is this one.
    const cleaner = page.scripts.filter((s) => s.args !== undefined)
    expect(cleaner.length).toBeGreaterThan(0)
    expect(cleaner.every((s) => s.args?.[0] === EXTENSION_ID)).toBe(true)
  })

  it("passes on its own extension's frames and lets another extension's go", async () => {
    const { side, tabId } = await linkedDesktop()
    await side.request('cdp.attach', { tabId })
    const child = (sessionId: string, url: string) =>
      chrome.emit({ tabId }, 'Target.attachedToTarget', { sessionId, targetInfo: { url } })
    child('own', `chrome-extension://${EXTENSION_ID}/frame.html`)
    child('other', `chrome-extension://${'b'.repeat(32)}/inject.html`)
    await expect
      .poll(() =>
        side.events
          .filter((e) => e.event === 'cdp.event')
          .map(
            (e) =>
              (e as unknown as { data: { params: { sessionId: string } } }).data.params.sessionId
          )
      )
      .toEqual(['own'])
    expect(chrome.state.commands).toContainEqual({
      target: { tabId },
      method: 'Target.detachFromTarget',
      params: { sessionId: 'other' }
    })
  })
})
