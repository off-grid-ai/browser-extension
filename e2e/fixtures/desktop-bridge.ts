// The desktop's extension bridge, for e2e: the REAL bridge service (shared verbatim with
// Off Grid AI Desktop) on the stub gateway, with the demo desktop's data behind it. So the
// suite pairs with real keys and real sealed calls; only the desktop's data and the user's
// click on its confirm dialog are stand-ins.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { generateKeyPair } from '../../src/shared/bridge/protocol'
import {
  createBridgeService,
  type BridgeFeatures,
  type PairedBrowser
} from '../../src/shared/bridge/service'
import { createStubLink } from '../../src/shared/desktop/stub-link'
import type { DesktopConversation } from '../../src/shared/desktop/link'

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

export interface StubDesktopBridge {
  /** Pairing codes the "desktop" was asked to confirm, newest last. */
  readonly codes: string[]
  /** Every raw request body the bridge received: what an observer on loopback could see. */
  readonly wire: string[]
  features: BridgeFeatures
  approve: boolean
  handle(req: IncomingMessage, res: ServerResponse): boolean
}

export async function createStubDesktopBridge(features = PRO): Promise<StubDesktopBridge> {
  const memory = new Map<string, unknown>()
  const demo = createStubLink(
    { get: async (k) => memory.get(k), set: async (k, v) => void memory.set(k, v) },
    Date.now,
    { deviceName: 'Off Grid AI Desktop' }
  )
  await demo.pair()
  let saved: readonly PairedBrowser[] = []
  const bridge: StubDesktopBridge = {
    codes: [],
    wire: [],
    features,
    approve: true,
    handle: () => false
  }
  const service = createBridgeService({
    keys: await generateKeyPair(),
    store: { list: async () => saved, save: async (b) => void (saved = b) },
    confirmPairing: async (code) => {
      bridge.codes.push(code)
      // The user reads the words, then clicks.
      await new Promise((r) => setTimeout(r, 600))
      return bridge.approve
    },
    data: {
      features: () => bridge.features,
      desktopName: () => 'Off Grid AI Desktop',
      listConversations: () => demo.listConversations(),
      putConversation: (c) => demo.putConversation(c as DesktopConversation),
      deleteConversation: (id) => demo.deleteConversation(id),
      listTools: () => demo.tools(),
      runTool: (name, args) => demo.runTool(name, args),
      vault: (request) => demo.vault(request as never)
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
  return bridge
}
