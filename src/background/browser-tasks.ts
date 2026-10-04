// Lets Off Grid AI Desktop run web tasks in this browser (Tasks > Web Use > Default browser).
// A shell, excluded from coverage: the handshake, the command dispatch and the tab fence are
// shared/bridge/socket-client.ts, tested.
//
// Connects only when all three hold: this browser is paired, the desktop asks for it
// (features.browserTasks), and the user granted this build's permission
// (shared/bridge/task-access.ts). Chromium drives the tab over chrome.debugger, and Chrome
// shows its "is debugging this browser" bar while a task runs. Firefox has no debugger API,
// so the desktop's Playwright tools are answered in the tab by the content script (page.call).

import browser from 'webextension-polyfill'
import { DEFAULT_GATEWAY } from '@shared/gateway/client'
import { linkCredentials } from '@shared/desktop/bridge-link'
import {
  connectBrowserSocket,
  type BrowserSocket,
  type TabDriver
} from '@shared/bridge/socket-client'
import { taskMode, taskPermission, type TaskMode } from '@shared/bridge/task-access'
import type { PageTool, PageToolResult } from '@shared/bridge/socket'
import { isInPageTool } from '@shared/agent/aria'
import { envelope } from '@shared/messaging/contracts'
import { desktop, bridgeKeys } from './desktop'
import { waitForLoad } from './tab-access'

interface Debuggee {
  tabId?: number
  sessionId?: string
}
interface ChromeDebugger {
  attach(target: Debuggee, version: string): Promise<void>
  detach(target: Debuggee): Promise<void>
  sendCommand(target: Debuggee, method: string, params?: object): Promise<unknown>
  getTargets(): Promise<Array<{ id: string; tabId?: number; title: string; url: string }>>
  onEvent: { addListener(f: (source: Debuggee, method: string, params?: unknown) => void): void }
  onDetach: { addListener(f: (source: Debuggee, reason: string) => void): void }
}

const chromeDebugger = (): ChromeDebugger | undefined =>
  (globalThis as { chrome?: { debugger?: ChromeDebugger } }).chrome?.debugger

const ALARM = 'offgrid-browser-tasks'
const NAVIGATION_MS = 45_000

function buildMode(): TaskMode {
  const m = browser.runtime.getManifest()
  return taskMode([...(m.optional_permissions ?? []), ...(m.permissions ?? [])].map(String))
}

/** One Playwright tool in the tab: navigation here, everything else in the page. */
async function pageTool(
  tabId: number,
  tool: PageTool,
  args: Record<string, unknown>
): Promise<PageToolResult> {
  if (tool === 'browser_navigate') {
    const url = String(args.url)
    const loaded = waitForLoad(tabId, NAVIGATION_MS)
    await browser.tabs.update(tabId, { url })
    return { text: (await loaded) ? `Navigated to ${url}.` : `Loading ${url}.`, isError: false }
  }
  if (!isInPageTool(tool)) {
    return { text: `${tool} is not available in this browser.`, isError: true }
  }
  await browser.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['content.js'] })
  const reply = (await browser.tabs.sendMessage(
    tabId,
    envelope({ type: 'page.call', tool, args }),
    { frameId: 0 }
  )) as { payload?: PageToolResult } | undefined
  return reply?.payload ?? { text: 'The page did not answer.', isError: true }
}

const noDebugger = (): Promise<never> => Promise.reject(new Error('cdp_unavailable'))

function driver(dbg: ChromeDebugger | undefined): TabDriver {
  return {
    cdp: dbg !== undefined,
    page: pageTool,
    async create(url) {
      const tab = await browser.tabs.create({ url, active: true })
      return { tabId: tab.id ?? -1, url: tab.pendingUrl ?? tab.url ?? url, title: tab.title ?? '' }
    },
    close: async (tabId) => void (await browser.tabs.remove(tabId)),
    attach: (tabId) => (dbg ? dbg.attach({ tabId }, '1.3') : noDebugger()),
    detach: (tabId) => (dbg ? dbg.detach({ tabId }).catch(() => undefined) : Promise.resolve()),
    async send(tabId, { method, params, sessionId }) {
      if (!dbg) {
        return noDebugger()
      }
      // chrome.debugger has no browser-level Target domain; answer the page's own target here.
      if (method === 'Target.getTargetInfo' && !sessionId) {
        const t = (await dbg.getTargets()).find((x) => x.tabId === tabId)
        if (!t) {
          throw new Error('The tab is gone.')
        }
        return {
          targetInfo: { targetId: t.id, type: 'page', title: t.title, url: t.url, attached: true }
        }
      }
      return dbg.sendCommand({ tabId, ...(sessionId ? { sessionId } : {}) }, method, params)
    }
  }
}

let socket: BrowserSocket | null = null
let connecting = false

async function wanted(): Promise<boolean> {
  const mode = buildMode()
  const permission = taskPermission(mode) as browser.Permissions.Permissions
  if (!(await browser.permissions.contains(permission))) {
    return false
  }
  if (mode === 'cdp' && !chromeDebugger()) {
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
  const dbg = chromeDebugger()
  if (socket || connecting) {
    return
  }
  if (dbg) {
    listenToDebugger(dbg)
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
      driver: driver(dbg),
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

let debuggerEvents = false

/** chrome.debugger appears only once the permission is granted: hook its events then. */
function listenToDebugger(dbg: ChromeDebugger): void {
  if (debuggerEvents) {
    return
  }
  debuggerEvents = true
  dbg.onEvent.addListener((source, method, params) => {
    if (source.tabId !== undefined) {
      socket?.emit({
        event: 'cdp.event',
        tabId: source.tabId,
        data: {
          method,
          params: params ?? {},
          ...(source.sessionId ? { sessionId: source.sessionId } : {})
        }
      })
    }
  })
  dbg.onDetach.addListener((source, reason) => {
    if (source.tabId !== undefined) {
      socket?.emit({ event: 'cdp.detached', tabId: source.tabId, data: { reason } })
    }
  })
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
