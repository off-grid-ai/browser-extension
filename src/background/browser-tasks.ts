// Lets Off Grid AI Desktop run web tasks in this browser (Tasks > Web Use > Default browser).
// A shell, excluded from coverage: the handshake, the command dispatch and the tab fence are
// shared/bridge/socket-client.ts, tested.
//
// Connects only when all three hold: this browser is paired, the desktop asks for it
// (features.browserTasks), and the user granted all-sites access. In Chrome the desktop drives
// the task tab with Playwright over chrome.debugger (shared/bridge/debugger-tabs.ts): trusted
// input, background screenshots, cross-origin frames, file uploads. Where there is no debugger
// (Firefox) its Playwright tools are answered in the tab by the content script (page.call).

import browser from 'webextension-polyfill'
import { linkCredentials } from '@shared/desktop/bridge-link'
import {
  connectBrowserSocket,
  type BrowserSocket,
  type TabDriver
} from '@shared/bridge/socket-client'
import { ALL_SITES } from '@shared/bridge/task-access'
import { createTabOffer } from '@shared/bridge/start-tab'
import { createDebuggerTabs, type DebuggerApi } from '@shared/bridge/debugger-tabs'
import { createFrameLog } from '@shared/agent/frame-log'
import { TASK_TABS_KEY, withTaskTab, withoutTab } from '@shared/agent/task-tabs'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'
import { gatewayAddress } from './transport'

// A closed tab is no longer a task's tab, nor a chat with one.
browser.tabs.onRemoved.addListener((tabId) => {
  void browser.storage.session
    .get(TASK_TABS_KEY)
    .then((got) =>
      browser.storage.session.set({ [TASK_TABS_KEY]: withoutTab(got[TASK_TABS_KEY], tabId) })
    )
    .catch(() => undefined)
})
import { frameLabel, MAX_FRAME_CHARS } from '@shared/agent/task-view'
import { captureWhileFront } from '@shared/agent/capture-guard'
import type { PageTool, PageToolResult } from '@shared/bridge/socket'
import { isInPageTool, mayNavigate } from '@shared/agent/aria'
import { envelope } from '@shared/messaging/contracts'
import { desktop, bridgeKeys } from './desktop'
import { actInTab, SETTLE_MS, waitForLoad } from './tab-access'

const ALARM = 'offgrid-browser-tasks'

/** Step screens of the tasks the panel handed over, for its Web Use row. Memory only. */
export const frameLog = createFrameLog()

/** JPEG at this quality keeps a step's screen well under MAX_FRAME_CHARS. */
const FRAME_QUALITY = 50

/**
 * The tab's screen after a step, for a watched task only, and only while the tab is the one
 * showing in its window for the whole capture (captureVisibleTab takes whatever is in front, not
 * a tab by id: capture-guard.ts). Best effort.
 */
async function recordStep(tabId: number, tool: PageTool, args: Record<string, unknown>) {
  if (!frameLog.watching(tabId)) {
    return
  }
  const tab = await browser.tabs.get(tabId).catch(() => null)
  if (!tab?.active || tab.windowId === undefined) {
    return
  }
  const windowId = tab.windowId
  const image = await captureWhileFront({
    front: async () => (await browser.tabs.get(tabId).catch(() => null))?.active === true,
    capture: () =>
      browser.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: FRAME_QUALITY }),
    watch: (changed) => {
      const activated = (info: browser.Tabs.OnActivatedActiveInfoType): void => {
        if (info.windowId === windowId) changed()
      }
      browser.tabs.onActivated.addListener(activated)
      return () => browser.tabs.onActivated.removeListener(activated)
    }
  })
  if (image && image.length <= MAX_FRAME_CHARS) {
    frameLog.push(tabId, { image, label: frameLabel(tool, args) })
  }
}

/** One Playwright tool in the tab, then its screen when the panel is watching the task. */
async function pageTool(
  tabId: number,
  tool: PageTool,
  args: Record<string, unknown>
): Promise<PageToolResult> {
  const result = await runPageTool(tabId, tool, args)
  if (!result.isError) {
    await recordStep(tabId, tool, args)
  }
  return result
}

/** One Playwright tool in the tab: navigation here, everything else in the page. */
async function runPageTool(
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

/** Chrome's debugger, where this browser has one (not Firefox). */
const debuggerApi = (globalThis as { chrome?: { debugger?: DebuggerApi } }).chrome?.debugger
/** The task tabs attached to it; their protocol events go to the desktop over the live link. */
const debuggerTabs = debuggerApi
  ? createDebuggerTabs(debuggerApi, (event) => socket?.emit(event))
  : null
const noDebugger = (): Promise<never> => Promise.reject(new Error('cdp_unavailable'))

/** What the user sees on the tabs a desktop task works in. */
const TASK_GROUP = { title: 'Off Grid AI', color: 'green' } as const

/**
 * Put a task's tab in the "Off Grid AI" group of its window, so it is plain which tab the desktop
 * is driving. Chrome only (tabGroups); elsewhere the tab is simply brought to the front.
 */
async function showAsTaskTab(tabId: number): Promise<void> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (!chromeApi?.tabGroups?.query) return
  try {
    const tab = await chromeApi.tabs.get(tabId)
    const [existing] = await chromeApi.tabGroups.query({
      windowId: tab.windowId,
      title: TASK_GROUP.title
    })
    const groupId = await chromeApi.tabs.group({
      tabIds: [tabId],
      ...(existing ? { groupId: existing.id } : { createProperties: { windowId: tab.windowId } })
    })
    await chromeApi.tabGroups.update(groupId, { ...TASK_GROUP, collapsed: false })
  } catch {
    // A label is a courtesy: the task runs the same without it.
  }
}

const DRIVER: TabDriver = {
  cdp: debuggerTabs !== null,
  page: pageTool,
  async create(url) {
    const tab = await browser.tabs.create({ url, active: true })
    if (tab.id !== undefined) await showAsTaskTab(tab.id)
    return { tabId: tab.id ?? -1, url: tab.pendingUrl ?? tab.url ?? url, title: tab.title ?? '' }
  },
  // The chat's tab was offered (the fence checked the offer). The task works in a copy of it, in
  // its own labeled tab: the same page with the same sign-ins, while the user's tab stays theirs.
  async adopt(tabId, url) {
    const copy = await browser.tabs.duplicate(tabId)
    const taskTab = copy?.id ?? tabId
    // The chat's live view follows the work into the copy.
    frameLog.follow(tabId, taskTab)
    // In front, so the user sees it work (and its live view can be captured); the panel keeps
    // showing the chat that started it (task-tabs.ts).
    const saved = (await browser.storage.session.get(TASK_TABS_KEY))[TASK_TABS_KEY]
    await browser.storage.session.set({ [TASK_TABS_KEY]: withTaskTab(saved, taskTab, tabId) })
    await browser.tabs.update(taskTab, { active: true })
    await showAsTaskTab(taskTab)
    if (url) {
      const loaded = waitForLoad(taskTab, SETTLE_MS)
      await browser.tabs.update(taskTab, { url })
      await loaded
    }
    const tab = await browser.tabs.get(taskTab)
    return { tabId: taskTab, url: tab.url ?? url ?? '', title: tab.title ?? '' }
  },
  close: async (tabId) => {
    await browser.tabs.remove(tabId)
  },
  attach: (tabId) => debuggerTabs?.attach(tabId) ?? noDebugger(),
  // The desktop is done with the tab: the pointer it drove leaves the page, and so does Chrome's
  // debugger, which takes its "started debugging" bar with it.
  detach: async (tabId) => {
    await browser.tabs
      .sendMessage(tabId, envelope({ type: 'agent.end' }), { frameId: 0 })
      .catch(() => undefined)
    await debuggerTabs?.detach(tabId)
  },
  send: (tabId, command) => debuggerTabs?.send(tabId, command) ?? noDebugger()
}

let socket: BrowserSocket | null = null
let connecting = false
/** Tasks the panel handed to the desktop, running now: the link stays open for them. */
let handedOver = 0

/** The chat's tab, offered to the desktop for the task the panel is about to hand it. */
export const tabOffer = createTabOffer(Date.now)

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
    if (handedOver === 0) {
      socket?.close()
    }
    return
  }
  await openLink()
}

/** Opens the live link to the desktop if it is not open. */
async function openLink(): Promise<void> {
  if (socket || connecting) {
    return
  }
  connecting = true
  let endpoint: string | undefined
  try {
    const creds = await linkCredentials(bridgeKeys)
    if (!creds) return
    endpoint = await gatewayAddress()
    const linked = await connectBrowserSocket({
      baseUrl: endpoint,
      ...creds,
      driver: DRIVER,
      takeOffer: tabOffer.take,
      connect: (url) => new WebSocket(url),
      now: Date.now
    })
    const current = await gatewayAddress()
    if (current !== endpoint) {
      linked?.close()
      return
    }
    socket = linked
    void linked?.closed.then(() => {
      if (socket === linked) socket = null
    })
  } finally {
    connecting = false
    const current = await gatewayAddress()
    if (endpoint && current !== endpoint) void syncBrowserTasks()
  }
}

/**
 * Keeps the live link open for one task the panel hands to the desktop, whatever Tasks > Web
 * Use says (the desktop runs a browser's own task in that browser). True once it is open.
 */
export async function holdLinkFor<T>(work: (linked: boolean) => Promise<T>): Promise<T> {
  handedOver++
  try {
    const allowed = await browser.permissions.contains(ALL_SITES).catch(() => false)
    if (allowed) {
      await openLink().catch(() => undefined)
    }
    return await work(allowed && socket !== null)
  } finally {
    handedOver--
    void syncBrowserTasks()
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
  browser.storage.local.onChanged.addListener((changes) => {
    const prefs = changes[PREFS_KEY]
    if (
      !prefs ||
      parsePrefs(prefs.oldValue).desktopAddress === parsePrefs(prefs.newValue).desktopAddress
    )
      return
    socket?.close()
    socket = null
    resync()
  })
}
