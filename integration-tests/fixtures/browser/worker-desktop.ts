// The desktop and the browser's IndexedDB, as the background worker meets them. Both are outside
// the extension: the desktop is the real bridge service behind a real local HTTP server, and
// IndexedDB is an in-memory store with the request/transaction shape the worker uses. The
// worker's own modules (desktop.ts, transport.ts, chats.ts, the bridge link) run for real.
//
// Point the worker at the server by writing its address into prefs through the fake browser
// (panel-browser.ts) before the first request: `await desktopWorld.useAddress()`.

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { generateKeyPair } from '../../../src/shared/bridge/protocol'
import { PREFS_KEY } from '../../../src/shared/prefs/prefs'
import { createBridgeService, type BridgeData } from '../bridge/service'
import { createStubDesktopBridge } from '../../../e2e/fixtures/desktop-bridge'
import type { BridgeFeatures } from '../../../src/shared/bridge/protocol'

/** The desktop's data. Each test gives what it uses; anything else fails loudly if asked. */
export type DesktopData = Partial<BridgeData>

const BASE: DesktopData = {
  features: () => ({ pro: true, chats: true, tools: true, connectors: true, vault: true }),
  desktopName: () => 'Off Grid AI Desktop'
}

function strict(data: DesktopData): BridgeData {
  return new Proxy({ ...BASE, ...data } as BridgeData, {
    get(target, key) {
      const value = Reflect.get(target, key)
      if (value === undefined && typeof key === 'string' && key !== 'then') {
        // Optional desktop capabilities read as absent; a required one the test did not give is a bug.
        return ['media', 'chat', 'selectConversationVersion'].includes(key)
          ? undefined
          : () => {
              throw new Error(`The test desktop has no ${key}`)
            }
      }
      return value
    }
  })
}

/** Start a desktop on 127.0.0.1 that approves pairing. Close it after the test. */
export async function startDesktop(data: DesktopData) {
  let saved: never[] = []
  const service = createBridgeService({
    keys: await generateKeyPair(),
    store: { list: async () => saved, save: async (b: never[]) => void (saved = [...b]) },
    confirmPairing: async () => true,
    data: strict(data),
    now: () => Date.now(),
    newId: () => 'device000001'
  })
  let requests = 0
  const server: Server = createServer((req, res) => {
    requests += 1
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', async () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const body = raw ? JSON.parse(raw) : null
      const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
      const reply =
        path === '/v1/extension/info'
          ? await service.info()
          : path === '/v1/extension/pair'
            ? await service.pair(body)
            : path === '/v1/extension/rpc'
              ? await service.rpc(body)
              : { status: 404, body: { error: 'not found' } }
      res.writeHead(reply.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(reply.body))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    address: `http://127.0.0.1:${port}/v1`,
    /** Write this desktop's address into the browser's prefs, as Settings does. */
    async useAddress(storage: { set(items: Record<string, unknown>): Promise<void> }) {
      await storage.set({ [PREFS_KEY]: { desktopAddress: `http://127.0.0.1:${port}/v1` } })
    },
    /** The desktop forgets every paired browser, as Unpair in its settings does. */
    forget: () => {
      saved = []
    },
    /** How many HTTP requests reached the desktop. */
    requests: () => requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

/** IndexedDB in memory: open, upgrade, and get/put on one object store per database. */
export function memoryIndexedDB() {
  const databases = new Map<string, Map<string, Map<unknown, unknown>>>()
  const request = <T>(run: () => T) => {
    const req = {
      result: undefined as T | undefined,
      error: null as unknown,
      onsuccess: null as null | (() => void),
      onerror: null as null | (() => void),
      onupgradeneeded: null as null | (() => void)
    }
    queueMicrotask(() => {
      try {
        req.result = run()
        req.onsuccess?.()
      } catch (error) {
        req.error = error
        req.onerror?.()
      }
    })
    return req
  }
  return {
    open(name: string) {
      const fresh = !databases.has(name)
      const stores = databases.get(name) ?? new Map<string, Map<unknown, unknown>>()
      databases.set(name, stores)
      const conn = {
        createObjectStore: (store: string) => void stores.set(store, new Map()),
        transaction: (store: string) => ({
          objectStore: () => {
            const rows = stores.get(store)!
            return {
              get: (key: unknown) => request(() => structuredClone(rows.get(key))),
              put: (value: unknown, key: unknown) =>
                request(() => void rows.set(key, structuredClone(value)))
            }
          }
        }),
        close: () => undefined
      }
      const req = request(() => conn)
      if (fresh) {
        queueMicrotask(() => {
          req.result = conn
          req.onupgradeneeded?.()
        })
      }
      return req
    }
  }
}

/**
 * The stub desktop with its live socket (e2e/fixtures/desktop-bridge.ts) on 127.0.0.1: pairing,
 * the sealed RPC and the sealed socket the desktop drives this browser's tabs over.
 */
export async function startLiveDesktop(features: BridgeFeatures) {
  let bridge!: Awaited<ReturnType<typeof createStubDesktopBridge>>
  const server: Server = createServer((req, res) => {
    if (!bridge.handle(req, res)) {
      res.writeHead(404).end()
    }
  })
  const upgraded = new Set<import('node:stream').Duplex>()
  server.on('upgrade', (req, socket, head) => {
    upgraded.add(socket)
    if (!bridge.upgrade(req, socket, head)) socket.destroy()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const address = `http://127.0.0.1:${port}/v1`
  bridge = await createStubDesktopBridge(features, address)
  return {
    bridge,
    async useAddress(storage: { set(items: Record<string, unknown>): Promise<void> }) {
      await storage.set({ [PREFS_KEY]: { desktopAddress: address } })
    },
    close: () => {
      server.closeAllConnections()
      upgraded.forEach((socket) => socket.destroy())
      return new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
}
