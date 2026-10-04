// Lets Off Grid AI Desktop run web tasks in this browser (Tasks > Web Use > Default browser).
// A shell, excluded from coverage: the handshake, the command dispatch and the tab fence are
// shared/bridge/socket-client.ts, tested.
//
// Connects only when all three hold: this browser is paired, the desktop asks for it
// (features.browserTasks), and the user granted the optional `debugger` permission. Chromium
// only: Firefox has no chrome.debugger. While a task runs, Chrome shows its own "is debugging
// this browser" bar, which is the user's cue and their way to stop it.

import browser from 'webextension-polyfill'
import { DEFAULT_GATEWAY } from '@shared/gateway/client'
import { linkCredentials } from '@shared/desktop/bridge-link'
import {
  connectBrowserSocket,
  type BrowserSocket,
  type TabDriver
} from '@shared/bridge/socket-client'
import { desktop, bridgeKeys } from './desktop'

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

export const DEBUGGER_PERMISSION = { permissions: ['debugger'] }
const ALARM = 'offgrid-browser-tasks'

function driver(dbg: ChromeDebugger): TabDriver {
  return {
    async create(url) {
      const tab = await browser.tabs.create({ url, active: true })
      return { tabId: tab.id ?? -1, url: tab.pendingUrl ?? tab.url ?? url, title: tab.title ?? '' }
    },
    close: async (tabId) => void (await browser.tabs.remove(tabId)),
    attach: (tabId) => dbg.attach({ tabId }, '1.3'),
    detach: (tabId) => dbg.detach({ tabId }).catch(() => undefined),
    async send(tabId, { method, params, sessionId }) {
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
  if (!chromeDebugger() || !(await browser.permissions.contains(DEBUGGER_PERMISSION))) {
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
  if (socket || connecting || !dbg) {
    return
  }
  listenToDebugger(dbg)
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
  // Chromium builds only: the manifest offers the optional debugger permission there.
  const m = browser.runtime.getManifest()
  const offered = [...(m.optional_permissions ?? []), ...(m.permissions ?? [])].map(String)
  if (!offered.includes('debugger')) {
    return
  }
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
