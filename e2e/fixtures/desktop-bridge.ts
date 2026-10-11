// The desktop's extension bridge, for e2e: the REAL bridge service (shared verbatim with
// Off Grid AI Desktop) on the stub gateway, with the demo desktop's data behind it. So the
// suite pairs with real keys and real sealed calls; only the desktop's data and the user's
// click on its confirm dialog are stand-ins.

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import { generateKeyPair, open, seal } from '../../src/shared/bridge/protocol'
import {
  createChannel,
  helloAad,
  linkName,
  newNonce,
  parseHello,
  parseUpstream,
  readyAad,
  SOCKET_PATH,
  type SocketEvent,
  type SocketOp
} from '../../src/shared/bridge/socket'
import {
  createBridgeService,
  type BridgeFeatures,
  type PairedBrowser
} from '../../src/shared/bridge/service'
import { createStubLink } from '../../src/shared/desktop/stub-link'
import { createDesktopChat } from './desktop-chat'
import type { ChatStart } from '../../src/shared/bridge/chat'
import { generate } from '../../integration-tests/fixtures/vault/generator'
import { parseLastPassCsv, serializeLastPassCsv } from '../../integration-tests/fixtures/vault/csv'
import type { VaultItem } from '../../src/shared/vault/protocol'
import { strength } from '../../integration-tests/fixtures/vault/strength'
import { previewTotp } from '../../integration-tests/fixtures/vault/totp'
import type { VaultRequest } from '../../src/shared/vault/protocol'
import type { DesktopConversation } from '../../src/shared/desktop/link'
import { createStubSettings } from '../../src/shared/desktop/stub-settings'
import { createScriptedWebTask, type ScriptedWebTask } from './desktop-web-task'

export const PRO: BridgeFeatures = {
  pro: true,
  chats: true,
  tools: true,
  connectors: true,
  vault: true
}
export const FREE: BridgeFeatures = {
  pro: false,
  chats: true,
  tools: false,
  connectors: true,
  vault: false
}

/** The desktop's end of the live socket, for driving this browser's tabs in a test. */
export interface DesktopSide {
  request(op: SocketOp, args?: Record<string, unknown>): Promise<unknown>
  readonly events: SocketEvent[]
}

export interface StubDesktopBridge {
  /** Resolves when a paired browser opens the live socket and passes the handshake. */
  browser(): Promise<DesktopSide>
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean
  /** Pairing codes the "desktop" was asked to confirm, newest last. */
  readonly codes: string[]
  /** Every raw request body the bridge received: what an observer on loopback could see. */
  readonly wire: string[]
  readonly chatRequests: ChatStart[]
  features: BridgeFeatures
  approve: boolean
  /** The desktop's web_use, scripted: what it does with a task the panel hands it. */
  readonly webTask: ScriptedWebTask
  /** Lock the vault from the desktop's side, as its timer or the user there does. */
  lockVault(): Promise<void>
  /** The desktop's chat list, to assert what the browser sent it. */
  conversations(): Promise<readonly { id: string; title: string; origin: string }[]>
  handle(req: IncomingMessage, res: ServerResponse): boolean
}

export async function createStubDesktopBridge(
  features = PRO,
  url = 'http://127.0.0.1:7878/v1'
): Promise<StubDesktopBridge> {
  const memory = new Map<string, unknown>()
  const settings = createStubSettings()
  const demo = createStubLink(
    {
      get: async (k) => memory.get(k),
      set: async (k, v) => {
        memory.set(k, v)
      }
    },
    Date.now,
    { deviceName: 'Off Grid AI Desktop' }
  )
  await demo.pair()
  let saved: readonly PairedBrowser[] = []
  const bridge: StubDesktopBridge = {
    codes: [],
    wire: [],
    chatRequests: [],
    features,
    approve: true,
    conversations: () => demo.listConversations(),
    lockVault: async () => {
      await demo.vault({ id: 'desktop-lock-01', type: 'lock' })
    },
    handle: () => false,
    browser: () => linked,
    upgrade: () => false,
    webTask: createScriptedWebTask(() => linked)
  }
  let onLinked: (side: DesktopSide) => void = () => undefined
  let linked = new Promise<DesktopSide>((resolve) => (onLinked = resolve))
  let activeSocket: WebSocket | null = null
  const service = createBridgeService({
    keys: await generateKeyPair(),
    store: {
      list: async () => saved,
      save: async (b) => {
        saved = b
      }
    },
    confirmPairing: async (code) => {
      bridge.codes.push(code)
      // The user reads the words, then clicks.
      await new Promise((r) => setTimeout(r, 600))
      return bridge.approve
    },
    data: {
      chat: createDesktopChat({
        demo,
        url,
        webTask: bridge.webTask,
        requests: bridge.chatRequests
      }),
      // As the desktop does: web tasks are on when Tasks > Web Use > Browser is Default browser.
      features: () =>
        settings.read('tasks').web.browserTarget === 'default_browser'
          ? { ...bridge.features, browserTasks: true }
          : bridge.features,
      desktopName: () => 'Off Grid AI Desktop',
      listConversations: () => demo.listConversations(),
      putConversation: (c) => demo.putConversation(c as DesktopConversation),
      deleteConversation: (id) => demo.deleteConversation(id),
      listTools: () => demo.tools(),
      // web_use with the chat's tab: the desktop's web task, scripted (desktop-web-task.ts).
      runTool: async (name, args, _browser, tabId) => {
        if (name === 'web_use' && tabId !== undefined) {
          bridge.webTask.start(tabId, String(args.goal ?? ''))
          return { ok: true, output: 'Web task started in your browser.' }
        }
        return demo.runTool(name, args)
      },
      latestTask: async (_browser, since, taskId) => {
        const task = bridge.webTask.latest(since)
        return task && (taskId === undefined || task.taskId === taskId) ? task : null
      },
      stopTask: async (_browser, taskId) => bridge.webTask.stop(taskId),
      setTaskRole: async () => ({ success: true }),
      readSettings: async (section) => settings.read(section),
      writeSettings: async (section, patch) => settings.write(section, patch),
      vault: async (raw) => {
        const request = raw as VaultRequest
        if (request.type === 'generatePassword')
          return { id: request.id, type: 'password', password: generate(request.spec) }
        if (request.type === 'strength')
          return { id: request.id, type: 'strength', value: strength(request.password) }
        if (request.type === 'previewTotp') {
          const code = await previewTotp(request.secret, Date.now())
          return code
            ? { id: request.id, type: 'totp', ...code }
            : { id: request.id, type: 'error', message: 'Invalid authenticator secret.' }
        }
        if (request.type === 'importCsv') {
          const parsed = parseLastPassCsv(request.text)
          if (parsed.error)
            return { id: request.id, type: 'error', message: 'The CSV could not be read.' }
          let saved = 0
          let skipped = parsed.skipped.length
          let failed = 0
          for (const item of parsed.items) {
            if (
              item.folder ||
              item.favorite ||
              (item.kind === 'login' && (item.totpSecret || item.urls.length > 1)) ||
              !['login', 'note'].includes(item.kind)
            ) {
              skipped++
              continue
            }
            const result = await demo.vault({ id: crypto.randomUUID(), type: 'create', item })
            if (result.type === 'saved') saved++
            else failed++
          }
          return { id: request.id, type: 'imported', saved, skipped, failed }
        }
        if (request.type === 'exportCsv') {
          const list = await demo.vault({ id: crypto.randomUUID(), type: 'list' })
          if (list.type !== 'items') return { ...list, id: request.id }
          const items: VaultItem[] = []
          for (const entry of list.entries) {
            const result = await demo.vault({
              id: crypto.randomUUID(),
              type: 'get',
              uuid: entry.uuid
            })
            if (result.type === 'item') items.push(result.item)
          }
          return {
            id: request.id,
            type: 'exported',
            text: serializeLastPassCsv(items),
            count: items.length
          }
        }
        return demo.vault(request)
      }
    },
    now: Date.now,
    newId: () => crypto.randomUUID().replaceAll('-', '')
  })

  bridge.handle = (req, res) => {
    const url = req.url ?? ''
    if (!url.startsWith('/v1/extension/')) {
      return false
    }
    let raw = ''
    req.on('data', (c) => (raw += String(c)))
    req.on('end', () => {
      bridge.wire.push(raw)
      const body = raw ? (JSON.parse(raw) as unknown) : null
      const reply = url.endsWith('/info')
        ? service.info()
        : url.endsWith('/pair')
          ? service.pair(body)
          : service.rpc(body)
      void Promise.resolve(reply).then((r) => {
        res.writeHead(r.status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(r.body))
      })
    })
    return true
  }
  // The desktop side of the live socket, as OGAD's bridge-socket.ts does it: sealed hello,
  // sealed answer bound to the browser's nonce, then sealed numbered frames.
  const sockets = new WebSocketServer({ noServer: true })
  const serve = async (ws: WebSocket, deviceId: string): Promise<void> => {
    const first = await new Promise<string>((r) => ws.once('message', (d) => r(String(d))))
    const known = await service.linkKey(deviceId)
    const hello = known
      ? parseHello(await open(known.key, helloAad(deviceId), JSON.parse(first)), Date.now())
      : null
    if (!known || !hello || !service.acceptNonce(deviceId, hello.nonce)) {
      ws.close(1008)
      return
    }
    const mine = newNonce()
    ws.send(JSON.stringify(await seal(known.key, readyAad(deviceId, hello.nonce), { nonce: mine })))
    const channel = createChannel({
      key: known.key,
      deviceId,
      link: linkName(hello.nonce, mine),
      role: 'desktop'
    })
    const waiting = new Map<
      number,
      (r: { ok: boolean; result?: unknown; error?: string }) => void
    >()
    const events: SocketEvent[] = []
    let next = 1
    ws.on('message', (d) => {
      void channel.open(String(d)).then((raw) => {
        const m = parseUpstream(raw)
        if (m && 'event' in m) {
          events.push(m)
        } else if (m) {
          waiting.get(m.id)?.(m)
        }
      })
    })
    activeSocket = ws
    ws.once('close', () => {
      if (activeSocket !== ws) return
      activeSocket = null
      linked = new Promise<DesktopSide>((resolve) => (onLinked = resolve))
    })
    onLinked({
      events,
      request: async (op, args = {}) => {
        const id = next++
        const reply = new Promise<{ ok: boolean; result?: unknown; error?: string }>((r) =>
          waiting.set(id, r)
        )
        ws.send(await channel.seal({ id, op, args }))
        const r = await reply
        if (!r.ok) {
          throw new Error(r.error)
        }
        return r.result
      }
    })
  }
  bridge.upgrade = (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname !== SOCKET_PATH) {
      return false
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      void serve(ws, url.searchParams.get('d') ?? '')
    })
    return true
  }
  return bridge
}
