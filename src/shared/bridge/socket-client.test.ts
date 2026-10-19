import { createTabOffer } from './start-tab'
import { describe, expect, it, vi } from 'vitest'
import { deriveSessionKey, generateKeyPair, open, seal } from './protocol'
import {
  createChannel,
  helloAad,
  linkName,
  newNonce,
  parseHello,
  parseUpstream,
  readyAad,
  type SealedChannel
} from './socket'
import {
  connectBrowserSocket,
  runCommand,
  socketUrl,
  type BrowserSocket,
  type TabDriver,
  type WebSocketLike,
  fenceOf
} from './socket-client'

const DEVICE = 'device000001'

class FakeWs implements WebSocketLike {
  sent: string[] = []
  closedWith: number | null = null
  private l: Record<string, Array<(e?: unknown) => void>> = { open: [], close: [], message: [] }
  send(text: string): void {
    this.sent.push(text)
  }
  close(code = 1000): void {
    if (this.closedWith !== null) return
    this.closedWith = code
    for (const f of this.l.close!) f()
  }
  addEventListener(type: string, f: (e: { data: unknown }) => void): void {
    this.l[type]!.push(f as (e?: unknown) => void)
  }
  fire(type: 'open' | 'message', data?: string): void {
    for (const f of [...this.l[type]!]) f(type === 'message' ? { data } : undefined)
  }
}

function recordingDriver(cdp = true): TabDriver & { log: string[] } {
  const log: string[] = []
  let next = 100
  return {
    log,
    cdp,
    page: async (id, tool, args) => {
      log.push(`page ${id} ${tool} ${JSON.stringify(args)}`)
      return { text: '- button "Go" [ref=e1]', isError: false }
    },
    create: async (url) => {
      log.push(`create ${url}`)
      return { tabId: ++next, url, title: '' }
    },
    adopt: async (id, url) => {
      log.push(`adopt ${id}${url ? ` ${url}` : ''}`)
      return { tabId: id, url: url ?? 'https://mine.test/', title: '' }
    },
    close: async (id) => void log.push(`close ${id}`),
    attach: async (id) => void log.push(`attach ${id}`),
    detach: async (id) => void log.push(`detach ${id}`),
    send: async (id, c) => {
      log.push(`send ${id} ${c.method}`)
      return { result: { value: 'Shop' } }
    }
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

/** A desktop that speaks the real protocol, driving the client through a fake socket. */
async function linked(driver = recordingDriver()) {
  const a = await generateKeyPair()
  const b = await generateKeyPair(true)
  const key = await deriveSessionKey(a.privateKey, b.publicKey, DEVICE)
  const ws = new FakeWs()
  const pending = connectBrowserSocket({
    baseUrl: 'http://127.0.0.1:7878/v1',
    deviceId: DEVICE,
    key,
    driver,
    connect: () => ws,
    now: Date.now,
    pingMs: 60_000
  })
  ws.fire('open')
  // Sealing the hello is WebCrypto work: wait for the frame, not for a fixed delay.
  await vi.waitFor(() => expect(ws.sent.length).toBeGreaterThan(0))
  const hello = parseHello(await open(key, helloAad(DEVICE), JSON.parse(ws.sent[0]!)), Date.now())
  const desktopNonce = newNonce()
  ws.fire(
    'message',
    JSON.stringify(await seal(key, readyAad(DEVICE, hello!.nonce), { nonce: desktopNonce }))
  )
  const socket = (await pending) as BrowserSocket
  const desk: SealedChannel = createChannel({
    key,
    deviceId: DEVICE,
    link: linkName(hello!.nonce, desktopNonce),
    role: 'desktop'
  })
  let seen = 1
  const command = async (id: number, op: string, args: Record<string, unknown>) => {
    ws.fire('message', await desk.seal({ id, op, args }))
    // Each command gets exactly one reply.
    await vi.waitFor(() => expect(ws.sent.length).toBeGreaterThan(seen))
    const replies = []
    while (seen < ws.sent.length) replies.push(parseUpstream(await desk.open(ws.sent[seen++]!)))
    return replies
  }
  return { ws, socket, driver, command }
}

describe('socketUrl', () => {
  it('points at the gateway socket for this device', () => {
    expect(socketUrl('http://127.0.0.1:7878/v1', 'device000001')).toBe(
      'ws://127.0.0.1:7878/v1/extension/socket?d=device000001'
    )
  })
})

describe('connectBrowserSocket', () => {
  it("passes the desktop's task label to the tab it opens, at most 60 characters", async () => {
    const labels: Array<string | undefined> = []
    const driver = recordingDriver()
    const { command } = await linked({
      ...driver,
      create: async (url, label) => {
        labels.push(label)
        return driver.create(url)
      }
    })
    await command(1, 'tab.create', { url: 'https://a.test/', label: 'Find trail boots' })
    await command(2, 'tab.create', { url: 'https://b.test/', label: 'x'.repeat(80) })
    await command(3, 'tab.create', { url: 'https://c.test/', label: 42 })
    await command(4, 'tab.create', { url: 'https://d.test/' })
    expect(labels).toEqual(['Find trail boots', 'x'.repeat(60), undefined, undefined])
  })

  it('opens a task tab, attaches, and relays CDP for it', async () => {
    const { command, driver } = await linked()
    const [opened] = await command(1, 'tab.create', { url: 'https://shop.example.test/' })
    expect(opened).toEqual({
      id: 1,
      ok: true,
      result: { tabId: 101, url: 'https://shop.example.test/', title: '' }
    })
    expect(await command(2, 'cdp.attach', { tabId: 101 })).toEqual([
      { id: 2, ok: true, result: {} }
    ])
    const [sent] = await command(3, 'cdp.send', {
      tabId: 101,
      method: 'Runtime.evaluate',
      params: { expression: 'document.title' }
    })
    expect(sent).toEqual({ id: 3, ok: true, result: { result: { value: 'Shop' } } })
    expect(driver.log).toEqual([
      'create https://shop.example.test/',
      'attach 101',
      'send 101 Runtime.evaluate'
    ])
  })

  it('replies not_allowed and never sends refused CDP calls to the tab', async () => {
    const { command, driver, socket } = await linked()
    const send = vi.spyOn(driver, 'send')
    try {
      await command(1, 'tab.create', { url: 'https://page.test/' })
      for (const args of [
        { method: 'Storage.getCookies' },
        { method: 'Network.getAllCookies' },
        { method: 'Browser.close' },
        { method: 'Unknown.command' },
        { method: 'Target.createTarget', params: { url: 'https://page.test/' } },
        { method: 'Page.navigateToHistoryEntry', params: { entryId: 1 } },
        { method: 'Page.navigate', params: { url: 'chrome://settings' } }
      ]) {
        expect(await command(2, 'cdp.send', { tabId: 101, ...args })).toEqual([
          { id: 2, ok: false, error: 'not_allowed' }
        ])
      }
      expect(send).not.toHaveBeenCalled()
      await command(3, 'cdp.send', {
        tabId: 101,
        method: 'Page.navigate',
        params: { url: 'https://page.test/' },
        sessionId: 'child-session'
      })
      expect(send).toHaveBeenCalledWith(101, {
        method: 'Page.navigate',
        params: { url: 'https://page.test/' },
        sessionId: 'child-session'
      })
    } finally {
      socket.close()
    }
  })

  it("never touches the user's other tabs", async () => {
    const { command, driver } = await linked()
    for (const op of ['cdp.attach', 'cdp.send', 'tab.close', 'cdp.detach']) {
      const [reply] = await command(9, op, { tabId: 7, method: 'Page.navigate' })
      expect(reply).toEqual({ id: 9, ok: false, error: 'That tab is not part of this task.' })
    }
    const [bad] = await command(10, 'tab.create', { url: 'chrome://settings' })
    expect(bad).toMatchObject({ ok: false, error: 'Only web pages can be opened.' })
    expect(driver.log).toEqual([])
  })

  it('reports events only for task tabs, and releases them when the link ends', async () => {
    const { command, socket, ws, driver } = await linked()
    await command(1, 'tab.create', { url: 'https://a.test/' })
    socket.emit({ event: 'cdp.event', tabId: 101, data: { method: 'Page.loadEventFired' } })
    socket.emit({ event: 'cdp.event', tabId: 7, data: { method: 'Page.loadEventFired' } })
    await vi.waitFor(() => expect(ws.sent.length).toBeGreaterThanOrEqual(3))
    await tick()
    expect(ws.sent).toHaveLength(3) // hello, the create reply, one event (not tab 7's)
    ws.close()
    await socket.closed
    expect(driver.log).toContain('detach 101')
  })

  it('admits reported children only through a current task opener', async () => {
    const { command, socket, ws } = await linked()
    try {
      await command(1, 'tab.create', { url: 'https://a.test/' })
      socket.emit({
        event: 'tab.opened',
        tabId: 102,
        data: { tabId: 102, openerTabId: 7, url: '', title: '' }
      })
      expect(await command(2, 'tabs.list', {})).toEqual([{ id: 2, ok: true, result: [101] }])
      socket.emit({
        event: 'tab.opened',
        tabId: 102,
        data: { tabId: 102, openerTabId: 101, url: '', title: '' }
      })
      expect([...socket.taskTabs]).toEqual([101, 102])
      await vi.waitFor(() => expect(ws.sent).toHaveLength(4))
    } finally {
      ws.close()
    }
  })

  it('drops the link on a frame it cannot open', async () => {
    const { ws } = await linked()
    ws.fire('message', '{"n":"AAAAAAAAAAAAAAAA","c":"AAAA"}')
    // Opening the frame is WebCrypto work: wait for it rather than a fixed tick.
    await vi.waitFor(() => expect(ws.closedWith).toBe(1008))
  })

  it('gives up when the desktop does not answer correctly', async () => {
    const a = await generateKeyPair()
    const b = await generateKeyPair(true)
    const key = await deriveSessionKey(a.privateKey, b.publicKey, DEVICE)
    const ws = new FakeWs()
    const pending = connectBrowserSocket({
      baseUrl: 'http://127.0.0.1:7878/v1',
      deviceId: DEVICE,
      key,
      driver: recordingDriver(),
      connect: () => ws,
      now: Date.now
    })
    ws.fire('open')
    await vi.waitFor(() => expect(ws.sent.length).toBeGreaterThan(0))
    ws.fire(
      'message',
      JSON.stringify(await seal(key, readyAad(DEVICE, newNonce()), { nonce: newNonce() }))
    )
    expect(await pending).toBeNull()
    expect(ws.closedWith).toBe(1008)

    const refused = new FakeWs()
    const none = connectBrowserSocket({
      baseUrl: 'http://127.0.0.1:7878/v1',
      deviceId: DEVICE,
      key,
      driver: recordingDriver(),
      connect: () => refused,
      now: Date.now
    })
    refused.close()
    expect(await none).toBeNull()
  })
})

describe('runCommand: the tab the chat offered', () => {
  it('lets the desktop take the offered tab once, and hands it back instead of closing it', async () => {
    const driver = recordingDriver(false)
    let offered: number | null = 42
    const fence = fenceOf(new Set(), (tabId) => {
      const taken = offered === tabId
      offered = null
      return taken
    })
    expect(
      await runCommand({ id: 1, op: 'tab.adopt', args: { tabId: 42 } }, driver, fence)
    ).toEqual({ tabId: 42, url: 'https://mine.test/', title: '' })
    expect([...fence.owned]).toEqual([42])
    await runCommand({ id: 2, op: 'tab.close', args: { tabId: 42 } }, driver, fence)
    expect(driver.log).toEqual(['adopt 42'])
    expect(fence.owned.size).toBe(0)
    await expect(
      runCommand({ id: 3, op: 'tab.adopt', args: { tabId: 42 } }, driver, fence)
    ).rejects.toThrow('not offered')
  })

  it('refuses any tab but the one offered, and a page that is not on the web', async () => {
    const driver = recordingDriver(false)
    const adopt = (args: Record<string, unknown>, offer: number | null) =>
      runCommand(
        { id: 1, op: 'tab.adopt', args },
        driver,
        fenceOf(new Set(), (tabId) => offer !== null && offer === tabId)
      )
    await expect(adopt({ tabId: 7 }, 42)).rejects.toThrow('not offered')
    await expect(adopt({ tabId: 7 }, null)).rejects.toThrow('not offered')
    await expect(adopt({}, 42)).rejects.toThrow('not offered')
    await expect(adopt({ tabId: 42, url: 'file:///etc/passwd' }, 42)).rejects.toThrow('web pages')
    expect(await adopt({ tabId: 42, url: 'https://x.com/' }, 42)).toMatchObject({ tabId: 42 })
    expect(driver.log).toEqual(['adopt 42 https://x.com/'])
  })

  it('adopts for the task the desktop names: each task only through its own offer', async () => {
    const driver = recordingDriver(false)
    const offers = createTabOffer(() => 0)
    offers.offer(42).bind('task-a')
    offers.offer(42).bind('task-b')
    const fence = fenceOf(new Set(), offers.take)
    const adopt = (taskId: string) =>
      runCommand({ id: 1, op: 'tab.adopt', args: { tabId: 42, taskId } }, driver, fence)
    await expect(adopt('task-c')).rejects.toThrow('not offered')
    expect(await adopt('task-b')).toMatchObject({ tabId: 42 })
    expect(await adopt('task-a')).toMatchObject({ tabId: 42 })
    await expect(adopt('task-a')).rejects.toThrow('not offered')
  })
})

describe('runCommand', () => {
  it('lists only task tabs and refuses a malformed CDP call', async () => {
    const owned = new Set([5])
    const driver = recordingDriver()
    expect(await runCommand({ id: 1, op: 'tabs.list', args: {} }, driver, fenceOf(owned))).toEqual([
      5
    ])
    await expect(
      runCommand({ id: 2, op: 'cdp.send', args: { tabId: 5 } }, driver, fenceOf(owned))
    ).rejects.toThrow('invalid')
    await runCommand({ id: 3, op: 'tab.close', args: { tabId: 5 } }, driver, fenceOf(owned))
    expect(owned.size).toBe(0)
  })

  it('says whether this browser drives tabs over the debugger', async () => {
    const run = (cdp: boolean) =>
      runCommand({ id: 1, op: 'browser.caps', args: {} }, recordingDriver(cdp), fenceOf(new Set()))
    expect(await run(true)).toEqual({ cdp: true })
    expect(await run(false)).toEqual({ cdp: false })
  })

  it('runs Playwright tools in task tabs only, web pages only, known tools only', async () => {
    const owned = new Set([5])
    const driver = recordingDriver(false)
    const call = (args: Record<string, unknown>) =>
      runCommand({ id: 1, op: 'page.call', args }, driver, fenceOf(owned))
    expect(await call({ tabId: 5, tool: 'browser_click', args: { target: 'e1' } })).toEqual({
      text: '- button "Go" [ref=e1]',
      isError: false
    })
    await call({ tabId: 5, tool: 'browser_snapshot', args: [1] })
    expect(driver.log).toEqual([
      'page 5 browser_click {"target":"e1"}',
      'page 5 browser_snapshot {}'
    ])
    await expect(call({ tabId: 9, tool: 'browser_snapshot', args: {} })).rejects.toThrow(
      'That tab is not part of this task.'
    )
    await expect(call({ tabId: 5, tool: 'browser_evaluate', args: {} })).rejects.toThrow('invalid')
    await expect(
      call({ tabId: 5, tool: 'browser_navigate', args: { url: 'file:///etc/passwd' } })
    ).rejects.toThrow('Only web pages can be opened.')
    await call({ tabId: 5, tool: 'browser_navigate', args: { url: 'https://a.test/' } })
    expect(driver.log.at(-1)).toBe('page 5 browser_navigate {"url":"https://a.test/"}')
  })
})
