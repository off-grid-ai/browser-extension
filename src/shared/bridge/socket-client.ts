// The browser end of the live link (socket.ts): lets Off Grid AI Desktop run a web task in
// this browser, signed in as the user. Pure apart from the injected WebSocket and tab driver,
// so the handshake, the command dispatch and the tab fence are tested in-process.
//
// The fence: the desktop may drive only tabs it opened on this link. It can never attach to,
// read or close the user's other tabs, and every tab it opened is released when the link ends.

import { isTaskChild } from './child-tab'
import { assertCdpAllowed, isWebPageUrl } from './cdp-policy'
import { open, seal } from './protocol'
import {
  createChannel,
  helloAad,
  linkName,
  newNonce,
  PAGE_TOOLS,
  parseCommand,
  parseReady,
  readyAad,
  SOCKET_PATH,
  type BrowserCaps,
  type PageTool,
  type PageToolResult,
  type SocketCommand,
  type SocketEvent
} from './socket'

/** The slice of the DOM WebSocket this needs. */
export interface WebSocketLike {
  send(text: string): void
  close(code?: number): void
  addEventListener(type: 'open' | 'close', listener: () => void): void
  addEventListener(type: 'message', listener: (e: { data: unknown }) => void): void
}

export interface TabInfo {
  readonly tabId: number
  readonly url: string
  readonly title: string
}

/**
 * What the desktop's commands do in the browser. The shell wires chrome.tabs and, where the
 * browser has one, chrome.debugger (debugger-tabs.ts).
 */
export interface TabDriver {
  /** True when attach/detach/send drive the debugger protocol; false means page() only. */
  readonly cdp: boolean
  /** `label`: a few words naming the task, shown on the tab's group. */
  create(url: string, label?: string): Promise<TabInfo>
  /** The user's tab offered for this task (start-tab.ts), at `url` when the task names one. */
  adopt(tabId: number, url?: string): Promise<TabInfo>
  close(tabId: number): Promise<void>
  attach(tabId: number): Promise<void>
  detach(tabId: number): Promise<void>
  send(
    tabId: number,
    command: { method: string; params: Record<string, unknown>; sessionId?: string }
  ): Promise<unknown>
  /** Run one Playwright MCP tool against the tab, from the extension. */
  page(tabId: number, tool: PageTool, args: Record<string, unknown>): Promise<PageToolResult>
}

export interface BrowserSocket {
  readonly taskTabs: ReadonlySet<number>
  /** Report something that happened in a tab. Ignored for tabs the desktop does not own. */
  emit(event: SocketEvent): void
  close(): void
  readonly closed: Promise<void>
}

export interface ConnectOptions {
  readonly baseUrl: string
  readonly deviceId: string
  readonly key: CryptoKey
  readonly driver: TabDriver
  connect(url: string): WebSocketLike
  now(): number
  /** Keep-alive interval. Chrome lets an extension worker sleep after 30 s of silence. */
  readonly pingMs?: number
  /** True, once, when the chat offered this tab for this task (start-tab.ts). */
  takeOffer?(tabId: number, taskId?: string): boolean
}

/** What the desktop may touch: the tabs it opened, plus the one the user's chat offered. */
export interface TabFence {
  readonly owned: Set<number>
  /** Offered tabs among `owned`: the user's own, so the desktop never closes them. */
  readonly adopted: Set<number>
  takeOffer(tabId: number, taskId?: string): boolean
}

export const fenceOf = (
  owned: Set<number>,
  takeOffer = (_tabId: number, _taskId?: string): boolean => false
): TabFence => ({
  owned,
  adopted: new Set(),
  takeOffer
})

/** ws://127.0.0.1:7878/v1/extension/socket?d=<deviceId> from the gateway's http base. */
export function socketUrl(baseUrl: string, deviceId: string): string {
  const origin = new URL(baseUrl).origin.replace(/^http/, 'ws')
  return `${origin}${SOCKET_PATH}?d=${encodeURIComponent(deviceId)}`
}

const tabIdOf = (args: Record<string, unknown>): number =>
  Number.isSafeInteger(args.tabId) ? (args.tabId as number) : -1

/** Carry out one command inside the fence. Throws with a short reason on refusal. */
export async function runCommand(
  cmd: SocketCommand,
  driver: TabDriver,
  fence: TabFence
): Promise<unknown> {
  const { owned } = fence
  if (cmd.op === 'browser.caps') {
    return { cdp: driver.cdp } satisfies BrowserCaps
  }
  if (cmd.op === 'tabs.list') {
    return [...owned]
  }
  if (cmd.op === 'tab.create') {
    const url = typeof cmd.args.url === 'string' ? cmd.args.url : ''
    if (!isWebPageUrl(url)) {
      throw new Error('Only web pages can be opened.')
    }
    const label = typeof cmd.args.label === 'string' ? cmd.args.label.slice(0, 60) : undefined
    const tab = await driver.create(url, label)
    owned.add(tab.tabId)
    return tab
  }
  const tabId = tabIdOf(cmd.args)
  if (cmd.op === 'tab.adopt') {
    return adoptTab(cmd.args, tabId, { driver, fence })
  }
  if (!owned.has(tabId)) {
    throw new Error('That tab is not part of this task.')
  }
  return runInTaskTab(cmd, tabId, { driver, fence })
}

/** A command on one tab the task owns (the fence already checked it). */
async function runInTaskTab(
  cmd: SocketCommand,
  tabId: number,
  ctx: { driver: TabDriver; fence: TabFence }
): Promise<unknown> {
  const { driver, fence } = ctx
  if (cmd.op === 'tab.close') {
    fence.owned.delete(tabId)
    // The user's own tab is handed back, never closed.
    if (!fence.adopted.delete(tabId)) {
      await driver.close(tabId)
    }
    return {}
  }
  if (cmd.op === 'cdp.attach') {
    await driver.attach(tabId)
    return {}
  }
  if (cmd.op === 'cdp.detach') {
    await driver.detach(tabId)
    return {}
  }
  if (cmd.op === 'page.call') {
    return pageCall(cmd.args, tabId, driver)
  }
  const { method, params, sessionId } = cmd.args
  if (typeof method !== 'string') {
    throw new Error('invalid')
  }
  const input =
    typeof params === 'object' && params !== null ? (params as Record<string, unknown>) : {}
  assertCdpAllowed(method, input)
  return driver.send(tabId, {
    method,
    params: input,
    ...(typeof sessionId === 'string' ? { sessionId } : {})
  })
}

/**
 * Only the tab this browser offered for the task, once; at a web page when one is named. The
 * desktop names the task (`taskId`, as tools.run returned it), so each task takes its own offer.
 */
async function adoptTab(
  args: Record<string, unknown>,
  tabId: number,
  ctx: { driver: TabDriver; fence: TabFence }
): Promise<TabInfo> {
  const taskId = typeof args.taskId === 'string' && args.taskId ? args.taskId : undefined
  if (tabId < 0 || !ctx.fence.takeOffer(tabId, taskId)) {
    throw new Error('That tab was not offered for this task.')
  }
  const url = typeof args.url === 'string' ? args.url : undefined
  if (url !== undefined && !isWebPageUrl(url)) {
    throw new Error('Only web pages can be opened.')
  }
  const tab = await ctx.driver.adopt(tabId, url)
  ctx.fence.owned.add(tab.tabId)
  ctx.fence.adopted.add(tab.tabId)
  return tab
}

const isPageTool = (v: unknown): v is PageTool => (PAGE_TOOLS as readonly unknown[]).includes(v)

function pageCall(
  args: Record<string, unknown>,
  tabId: number,
  driver: TabDriver
): Promise<PageToolResult> {
  const { tool, args: toolArgs } = args
  if (!isPageTool(tool)) {
    throw new Error('invalid')
  }
  const input =
    typeof toolArgs === 'object' && toolArgs !== null && !Array.isArray(toolArgs)
      ? (toolArgs as Record<string, unknown>)
      : {}
  // Navigation goes through the same rule as opening a tab: web pages only.
  if (tool === 'browser_navigate' && !isWebPageUrl(input.url)) {
    throw new Error('Only web pages can be opened.')
  }
  return driver.page(tabId, tool, input)
}

function nextMessage(ws: WebSocketLike): Promise<string | null> {
  return new Promise((resolve) => {
    ws.addEventListener('message', (e) => resolve(typeof e.data === 'string' ? e.data : null))
    ws.addEventListener('close', () => resolve(null))
  })
}

function opened(ws: WebSocketLike): Promise<boolean> {
  return new Promise((resolve) => {
    ws.addEventListener('open', () => resolve(true))
    ws.addEventListener('close', () => resolve(false))
  })
}

/** Connect, run the handshake, and serve commands. Null if the desktop refused or is away. */
export async function connectBrowserSocket(opts: ConnectOptions): Promise<BrowserSocket | null> {
  const ws = opts.connect(socketUrl(opts.baseUrl, opts.deviceId))
  if (!(await opened(ws))) {
    return null
  }
  const nonce = newNonce()
  const answer = nextMessage(ws)
  ws.send(JSON.stringify(await seal(opts.key, helloAad(opts.deviceId), { nonce, ts: opts.now() })))
  const text = await answer
  const ready = text
    ? parseReady(await open(opts.key, readyAad(opts.deviceId, nonce), JSON.parse(text)))
    : null
  if (!ready) {
    ws.close(1008)
    return null
  }
  const channel = createChannel({
    key: opts.key,
    deviceId: opts.deviceId,
    link: linkName(nonce, ready.nonce),
    role: 'browser'
  })
  const owned = new Set<number>()
  const fence = fenceOf(owned, (tabId, taskId) => opts.takeOffer?.(tabId, taskId) ?? false)
  let done = (): void => undefined
  const closed = new Promise<void>((resolve) => (done = resolve))
  const send = (message: unknown): void => {
    void channel.seal(message).then((frame) => ws.send(frame))
  }
  const ping = setInterval(() => send({ event: 'ping', tabId: 0, data: {} }), opts.pingMs ?? 20_000)

  const release = (): void => {
    clearInterval(ping)
    for (const tabId of owned) {
      void opts.driver.detach(tabId).catch(() => undefined)
    }
    owned.clear()
    done()
  }
  // The answer was read before this listener existed: every message it sees is a command.
  ws.addEventListener('message', (e) => {
    void channel.open(typeof e.data === 'string' ? e.data : '').then(async (raw) => {
      const cmd = raw === null ? null : parseCommand(raw)
      if (!cmd) {
        ws.close(1008)
        return
      }
      try {
        send({ id: cmd.id, ok: true, result: await runCommand(cmd, opts.driver, fence) })
      } catch (error) {
        send({ id: cmd.id, ok: false, error: error instanceof Error ? error.message : 'failed' })
      }
    })
  })
  ws.addEventListener('close', release)

  return {
    taskTabs: owned,
    emit(event) {
      if (event.event === 'tab.opened') {
        const openerTabId = event.data.openerTabId
        if (
          typeof openerTabId !== 'number' ||
          !isTaskChild({ openerTabId }, owned, owned.size > 0)
        ) {
          return
        }
        owned.add(event.tabId)
      }
      if (owned.has(event.tabId)) {
        if (event.event === 'tab.removed') {
          owned.delete(event.tabId)
        }
        send(event)
      }
    },
    close() {
      ws.close(1000)
    },
    closed
  }
}
