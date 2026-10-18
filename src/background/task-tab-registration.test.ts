import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import browser from 'webextension-polyfill'
import { TASK_TABS_KEY } from '@shared/agent/task-tabs'
import { deriveSessionKey, generateKeyPair, open, seal } from '@shared/bridge/protocol'
import {
  createChannel,
  helloAad,
  linkName,
  newNonce,
  parseHello,
  parseUpstream,
  readyAad
} from '@shared/bridge/socket'
import {
  connectBrowserSocket,
  type WebSocketLike,
  type TabDriver
} from '@shared/bridge/socket-client'
import { registerTaskTab, registerTaskTabListeners, taskGroupTitle } from './task-tab-registration'

const api = vi.hoisted(() => ({
  stored: {} as Record<string, unknown>,
  created: [] as Array<(tab: browser.Tabs.Tab) => void>,
  removed: [] as Array<(id: number) => void>,
  executeScript: vi.fn(),
  sendMessage: vi.fn(),
  update: vi.fn(),
  remove: vi.fn()
}))

vi.mock('webextension-polyfill', () => ({
  default: {
    storage: {
      session: {
        get: async (key: string) => ({ [key]: api.stored[key] }),
        set: async (values: Record<string, unknown>) => Object.assign(api.stored, values)
      }
    },
    scripting: { executeScript: api.executeScript },
    tabs: {
      sendMessage: api.sendMessage,
      update: api.update,
      remove: api.remove,
      onCreated: {
        addListener: (listener: (tab: browser.Tabs.Tab) => void) => api.created.push(listener)
      },
      onRemoved: { addListener: (listener: (id: number) => void) => api.removed.push(listener) }
    }
  }
}))

class Peer implements WebSocketLike {
  sent: string[] = []
  listeners: Record<string, Array<(event: { data: unknown }) => void>> = {
    open: [],
    close: [],
    message: []
  }
  send(text: string): void {
    this.sent.push(text)
  }
  close(): void {
    this.fire('close')
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
    this.listeners[type]!.push(listener)
  }
  fire(type: string, data?: unknown): void {
    this.listeners[type]!.forEach((listener) => listener({ data }))
  }
}

const sockets: Peer[] = []
beforeEach(() => {
  api.stored = {}
  api.created = []
  api.removed = []
  api.executeScript.mockReset().mockResolvedValue([])
  api.sendMessage.mockReset().mockResolvedValue(undefined)
  api.update.mockReset()
  api.remove.mockReset().mockImplementation(async (id: number) => {
    api.removed.forEach((listener) => listener(id))
  })
})
afterEach(() => {
  sockets.splice(0).forEach((peer) => peer.close())
})

async function linked() {
  const pair = await generateKeyPair()
  const key = await deriveSessionKey(pair.privateKey, pair.publicKey, 'device000001')
  const ws = new Peer()
  sockets.push(ws)
  const driver: TabDriver = {
    cdp: true,
    create: async (url) => {
      await registerTaskTab(7, 7, 'created')
      return { tabId: 7, url, title: '' }
    },
    adopt: async (id) => {
      await registerTaskTab(id, id, 'adopted')
      return { tabId: id, url: '', title: '' }
    },
    attach: async () => undefined,
    detach: async () => undefined,
    send: async () => ({}),
    close: async (id) => browser.tabs.remove(id),
    page: async () => ({ text: '', isError: false })
  }
  const pending = connectBrowserSocket({
    baseUrl: 'http://127.0.0.1:7878',
    deviceId: 'device000001',
    key,
    driver,
    connect: () => ws,
    now: Date.now,
    takeOffer: (id) => id === 7
  })
  ws.fire('open')
  await vi.waitFor(() => expect(ws.sent).toHaveLength(1))
  const hello = parseHello(
    await open(key, helloAad('device000001'), JSON.parse(ws.sent[0]!)),
    Date.now()
  )!
  const nonce = newNonce()
  ws.fire(
    'message',
    JSON.stringify(await seal(key, readyAad('device000001', hello.nonce), { nonce }))
  )
  const socket = (await pending)!
  const desktop = createChannel({
    key,
    deviceId: 'device000001',
    link: linkName(hello.nonce, nonce),
    role: 'desktop'
  })
  let seen = 1
  let id = 0
  const receive = async () => {
    await vi.waitFor(() => expect(ws.sent.length).toBeGreaterThan(seen))
    return parseUpstream(await desktop.open(ws.sent[seen++]!))
  }
  const command = async (op: string, args: Record<string, unknown>) => {
    ws.fire('message', await desktop.seal({ id: ++id, op, args }))
    return receive()
  }
  registerTaskTabListeners(() => socket)
  const created = (tab: Partial<browser.Tabs.Tab>) =>
    api.created.forEach((listener) => listener(tab as browser.Tabs.Tab))
  return { socket, command, receive, created }
}

it.each(['tab.adopt', 'tab.create'])(
  'follows children of %s tabs and keeps the opener registered',
  async (op) => {
    const { socket, command, receive, created } = await linked()
    expect(await command(op, { tabId: 7, url: 'https://jobs.test/' })).toMatchObject({ ok: true })
    created({
      id: 8,
      openerTabId: 7,
      pendingUrl: 'https://apply.test/',
      url: 'about:blank',
      title: 'Apply'
    })
    expect(await receive()).toEqual({
      event: 'tab.opened',
      tabId: 8,
      data: { tabId: 8, openerTabId: 7, url: 'https://apply.test/', title: 'Apply' }
    })
    expect(api.stored[TASK_TABS_KEY]).toEqual({ '7': 7, '8': 7 })
    expect([...socket.taskTabs]).toEqual([7, 8])
    expect(api.sendMessage).toHaveBeenCalledWith(
      8,
      expect.objectContaining({ payload: { type: 'agent.show' } }),
      { frameId: 0 }
    )
    expect(api.update).not.toHaveBeenCalled()
    expect(await command('cdp.attach', { tabId: 8 })).toMatchObject({ ok: true })
    expect(await command('cdp.send', { tabId: 8, method: 'Runtime.evaluate' })).toMatchObject({
      ok: true
    })
    api.removed.forEach((listener) => listener(8))
    expect(await receive()).toEqual({ event: 'tab.removed', tabId: 8, data: {} })
    await vi.waitFor(() => expect(api.stored[TASK_TABS_KEY]).toEqual({ '7': 7 }))
    expect([...socket.taskTabs]).toEqual([7])
    expect(await command('cdp.attach', { tabId: 8 })).toMatchObject({ ok: false })
    created({ id: 9, openerTabId: 7 })
    expect(await receive()).toMatchObject({ data: { url: '', title: '' } })
    const closing = command('tab.close', { tabId: 9 })
    expect(await closing).toMatchObject({ ok: true })
    await vi.waitFor(() => expect(api.stored[TASK_TABS_KEY]).toEqual({ '7': 7 }))
    expect(api.remove).toHaveBeenCalledWith(9)
  }
)

it('ignores unrelated tabs and children after the task releases its opener', async () => {
  const { command, created, socket } = await linked()
  await command('tab.adopt', { tabId: 7 })
  created({ id: 8 })
  created({ id: 9, openerTabId: 99 })
  created({ openerTabId: 7 })
  expect(await command('tabs.list', {})).toMatchObject({ result: [7] })
  await command('tab.close', { tabId: 7 })
  created({ id: 10, openerTabId: 7 })
  expect(await command('tabs.list', {})).toMatchObject({ result: [] })
  expect(socket.taskTabs.size).toBe(0)
  expect(api.stored[TASK_TABS_KEY]).toEqual({ '7': 7 })
  expect(api.executeScript).toHaveBeenCalledTimes(1)
})

it('reports url when there is no pending url', async () => {
  const { command, created, receive } = await linked()
  await command('tab.adopt', { tabId: 7 })
  created({ id: 8, openerTabId: 7, url: 'https://apply.test/' })
  expect(await receive()).toMatchObject({ data: { url: 'https://apply.test/', title: '' } })
})

it.each(['created', 'adopted', 'child'] as const)(
  'registers %s tabs without moving the adopted user tab into a group',
  async (kind) => {
    const group = vi.fn().mockResolvedValue(3)
    vi.stubGlobal('chrome', {
      tabs: { get: async () => ({ windowId: 1 }), group },
      tabGroups: { query: async () => [], update: async () => undefined }
    })
    try {
      await registerTaskTab(7, 7, kind)
      expect(group).toHaveBeenCalledTimes(kind === 'adopted' ? 0 : 1)
      expect(api.stored[TASK_TABS_KEY]).toEqual({ '7': 7 })
      expect(api.sendMessage).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ payload: { type: 'agent.show' } }),
        { frameId: 0 }
      )
    } finally {
      vi.unstubAllGlobals()
    }
  }
)

it('titles a task group "OGA: <task>", or by the site when the desktop sends no label', () => {
  expect(taskGroupTitle('Wikipedia featured article', 'https://en.wikipedia.org/')).toBe(
    'OGA: Wikipedia featured article'
  )
  expect(taskGroupTitle(undefined, 'https://www.amazon.in/s?k=salt')).toBe('OGA: amazon.in')
  expect(taskGroupTitle('  ', 'not a url')).toBe('OGA')
})
