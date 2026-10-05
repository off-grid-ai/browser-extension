// Lets Off Grid AI Desktop run web tasks in this browser (Tasks > Web Use > Default browser).
// A shell, excluded from coverage: the handshake, the command dispatch and the tab fence are
// shared/bridge/socket-client.ts, tested.
//
// Connects only when all three hold: this browser is paired, the desktop asks for it
// (features.browserTasks), and the user granted all-sites access. The desktop's Playwright
// tools are answered in the task tab by the content script (page.call). No debugger: Chrome
// will not offer it as an optional permission, and as a required one it would warn every
// user at install.

import browser from 'webextension-polyfill'
import { DEFAULT_GATEWAY } from '@shared/gateway/client'
import { linkCredentials } from '@shared/desktop/bridge-link'
import {
  connectBrowserSocket,
  type BrowserSocket,
  type TabDriver
} from '@shared/bridge/socket-client'
import { ALL_SITES } from '@shared/bridge/task-access'
import type { PageTool, PageToolResult } from '@shared/bridge/socket'
import { isInPageTool, mayNavigate } from '@shared/agent/aria'
import { envelope } from '@shared/messaging/contracts'
import { desktop, bridgeKeys } from './desktop'
import { actInTab, SETTLE_MS, waitForLoad } from './tab-access'

const ALARM = 'offgrid-browser-tasks'

/** One Playwright tool in the tab: navigation here, everything else in the page. */
async function pageTool(
  tabId: number,
  tool: PageTool,
  args: Record<string, unknown>
): Promise<PageToolResult> {
  if (tool === 'browser_navigate') {
    const url = String(args.url)
    const loaded = waitForLoad(tabId, SETTLE_MS)
    await browser.tabs.update(tabId, { url })
    return { text: (await loaded) ? `Navigated to ${url}.` : `Loading ${url}.`, isError: false }
  }
  if (!isInPageTool(tool)) {
    return { text: `${tool} is not available in this browser.`, isError: true }
  }
  // The desktop calls the next tool as soon as the last returns, so the tab may still be
  // loading: a page it just opened, or one the last click is navigating to. Answer from the
  // page that is there once it has loaded, never from an empty or half-gone one.
  const { reply, navigated } = await actInTab(tabId, mayNavigate(tool), () =>
    inPage(tabId, tool, args)
  )
  if (reply) {
    return reply
  }
  // The action left the page before it could answer; it did happen.
  return navigated
    ? { text: 'Done. The page changed.', isError: false }
    : { text: 'The page did not answer.', isError: true }
}

async function inPage(
  tabId: number,
  tool: PageTool,
  args: Record<string, unknown>
): Promise<PageToolResult | null> {
  await browser.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['content.js'] })
  const reply = (await browser.tabs.sendMessage(
    tabId,
    envelope({ type: 'page.call', tool, args }),
    { frameId: 0 }
  )) as { payload?: PageToolResult } | undefined
  return reply?.payload ?? null
}

const noDebugger = (): Promise<never> => Promise.reject(new Error('cdp_unavailable'))

const DRIVER: TabDriver = {
  cdp: false,
  page: pageTool,
  async create(url) {
    const tab = await browser.tabs.create({ url, active: true })
    return { tabId: tab.id ?? -1, url: tab.pendingUrl ?? tab.url ?? url, title: tab.title ?? '' }
  },
  close: async (tabId) => void (await browser.tabs.remove(tabId)),
  attach: noDebugger,
  // The desktop is done with the tab: the pointer it drove leaves the page.
  detach: async (tabId) => {
    await browser.tabs
      .sendMessage(tabId, envelope({ type: 'agent.end' }), { frameId: 0 })
      .catch(() => undefined)
  },
  send: noDebugger
}

let socket: BrowserSocket | null = null
let connecting = false

async function wanted(): Promise<boolean> {
  if (!(await browser.permissions.contains(ALL_SITES))) {
    return false
  }
  const state = await desktop.state()
  return state.mode === 'sync' && state.paired && state.features?.browserTasks === true
}

/** Connect when wanted, disconnect when not. Safe to call often. */
export async function syncBrowserTasks(): Promise<void> {
  const want = await wanted().catch(() => false)
  if (!want) {
    socket?.close()
    return
  }
  if (socket || connecting) {
    return
  }
  const creds = await linkCredentials(bridgeKeys)
  if (!creds) {
    return
  }
  connecting = true
  try {
    socket = await connectBrowserSocket({
      baseUrl: DEFAULT_GATEWAY,
      ...creds,
      driver: DRIVER,
      connect: (url) => new WebSocket(url),
      now: Date.now
    })
    void socket?.closed.then(() => {
      socket = null
    })
  } finally {
    connecting = false
  }
}

export function registerBrowserTasks(): void {
  browser.tabs.onRemoved.addListener((tabId) => {
    socket?.emit({ event: 'tab.removed', tabId, data: {} })
  })
  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.url !== undefined || change.title !== undefined) {
      socket?.emit({
        event: 'tab.updated',
        tabId,
        data: { url: tab.url ?? '', title: tab.title ?? '' }
      })
    }
  })
  // Re-check now, every minute (the worker may have slept), and when access changes.
  const resync = () => void syncBrowserTasks()
  resync()
  void browser.alarms.create(ALARM, { periodInMinutes: 1 })
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) {
      resync()
    }
  })
  browser.permissions.onAdded.addListener(resync)
  browser.permissions.onRemoved.addListener(resync)
}
