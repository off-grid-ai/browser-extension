// The real desktop link: a private, paired, end-to-end sealed channel to Off Grid AI Desktop's
// extension bridge (desktop src/main/extension-bridge/, protocol in shared/bridge/protocol.ts).
//
// Pure apart from injected transport and key storage, so the whole client is tested in-process
// against the real bridge service. What this browser can do follows what the desktop reports:
// the vault and native tools need Pro; chats and connectors are core.

import type { Transport } from '../gateway/client'
import { DEFAULT_GATEWAY } from '../gateway/client'
import {
  BRIDGE_VERSION,
  deriveSessionKey,
  exportPublicKey,
  generateKeyPair,
  importPublicKey,
  open,
  pairingCode,
  parseRpcResponse,
  requestAad,
  responseAad,
  seal,
  type RpcMethod
} from '../bridge/protocol'
import { parseResponse, type VaultRequest, type VaultResponse } from '../vault/protocol'
import type { SettingsBySection, SettingsSection } from '../bridge/settings'
import { parseConversation } from './merge'
import type {
  DesktopConversation,
  DesktopLink,
  DesktopTool,
  LinkFeatures,
  DesktopTaskState,
  LinkState,
  ToolRun
} from './link'

/** What this browser keeps: its own key pair (private key non-extractable) and its pairing. */
export interface BridgeIdentity {
  readonly keyPair: CryptoKeyPair
  readonly deviceId?: string
  readonly desktopKey?: string
}

export interface BridgeKeyStore {
  load(): Promise<BridgeIdentity | null>
  save(identity: BridgeIdentity): Promise<void>
}

export interface BridgeLinkOptions {
  readonly transport: Transport
  readonly keys: BridgeKeyStore
  readonly deviceName: string
  readonly baseUrl?: string
  now(): number
  newId(): string
}

class Unauthorized extends Error {}

/** The desktop answers with short codes; these are what a person (or the model) reads. */
const ERROR_COPY: Record<string, string> = {
  pro_required: 'This tool needs Off Grid AI Pro on the desktop.',
  tools_unavailable:
    'Off Grid AI Desktop has no tools for the browser yet. Update it to the latest version.',
  connectors_unavailable: 'No connectors are set up in Off Grid AI Desktop.',
  chats_unavailable: 'Chat sync is off in Off Grid AI Desktop.'
}
const readable = (error: unknown) => {
  const message = error instanceof Error ? error.message : 'failed'
  return ERROR_COPY[message] ?? message
}

const DESKTOP_NAME = 'Off Grid AI Desktop'

function parseFeatures(raw: unknown): LinkFeatures | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const f = raw as Record<string, unknown>
  const keys = ['pro', 'chats', 'tools', 'connectors', 'vault'] as const
  return keys.every((k) => typeof f[k] === 'boolean')
    ? ({
        pro: f.pro,
        chats: f.chats,
        tools: f.tools,
        connectors: f.connectors,
        vault: f.vault,
        ...(f.browserTasks === true ? { browserTasks: true } : {})
      } as LinkFeatures)
    : null
}

/** The paired device id and session key, for the live socket. Null before pairing. */
export async function linkCredentials(
  keys: BridgeKeyStore
): Promise<{ deviceId: string; key: CryptoKey } | null> {
  const id = await keys.load()
  if (!id?.deviceId || !id.desktopKey) {
    return null
  }
  const peer = await importPublicKey(id.desktopKey)
  return peer
    ? {
        deviceId: id.deviceId,
        key: await deriveSessionKey(id.keyPair.privateKey, peer, id.deviceId)
      }
    : null
}

function parseTool(raw: unknown): DesktopTool | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const t = raw as Record<string, unknown>
  if (typeof t.name !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(t.name)) {
    return null
  }
  const source = t.source === 'native' ? 'native' : 'connector'
  return {
    name: t.name,
    description: typeof t.description === 'string' ? t.description.slice(0, 2000) : '',
    parameters:
      typeof t.parameters === 'object' && t.parameters !== null
        ? (t.parameters as Record<string, unknown>)
        : { type: 'object', properties: {} },
    source,
    ...(source === 'connector' && typeof t.connector === 'string' ? { connector: t.connector } : {})
  }
}

export function createBridgeLink(opts: BridgeLinkOptions): DesktopLink {
  const base = opts.baseUrl ?? DEFAULT_GATEWAY
  let pairing: LinkState['pairing']
  let sessionKey: { deviceId: string; key: Promise<CryptoKey> } | null = null

  async function identity(): Promise<BridgeIdentity> {
    const existing = await opts.keys.load()
    if (existing) {
      return existing
    }
    const fresh: BridgeIdentity = { keyPair: await generateKeyPair(false) }
    await opts.keys.save(fresh)
    return fresh
  }

  async function keyFor(id: BridgeIdentity & { deviceId: string; desktopKey: string }) {
    if (sessionKey?.deviceId !== id.deviceId) {
      sessionKey = {
        deviceId: id.deviceId,
        key: importPublicKey(id.desktopKey).then((peer) => {
          if (!peer) {
            throw new Unauthorized()
          }
          return deriveSessionKey(id.keyPair.privateKey, peer, id.deviceId)
        })
      }
    }
    return sessionKey.key
  }

  async function rpc(method: RpcMethod, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = await opts.keys.load()
    if (!id?.deviceId || !id.desktopKey) {
      throw new Unauthorized()
    }
    const paired = { ...id, deviceId: id.deviceId, desktopKey: id.desktopKey }
    const key = await keyFor(paired)
    const requestId = opts.newId()
    const sealed = await seal(key, requestAad(paired.deviceId), {
      id: requestId,
      ts: opts.now(),
      method,
      params
    })
    const res = await opts.transport.request(`${base}/extension/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ v: BRIDGE_VERSION, d: paired.deviceId, ...sealed })
    })
    const text = await res.text()
    if (res.status === 401) {
      throw new Unauthorized()
    }
    const reply = parseRpcResponse(
      res.ok ? await open(key, responseAad(paired.deviceId, requestId), JSON.parse(text)) : null,
      requestId
    )
    if (!reply) {
      throw new Error('The desktop sent an answer that could not be verified.')
    }
    if (!reply.ok) {
      throw new Error(reply.error)
    }
    return reply.result
  }

  async function finishPairing(id: BridgeIdentity, desktopKey: string, publicKey: string) {
    try {
      const res = await opts.transport.request(`${base}/extension/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ v: BRIDGE_VERSION, publicKey, deviceName: opts.deviceName })
      })
      const body = JSON.parse(await res.text()) as { deviceId?: unknown }
      if (res.ok && typeof body.deviceId === 'string') {
        await opts.keys.save({ keyPair: id.keyPair, deviceId: body.deviceId, desktopKey })
        sessionKey = null
        pairing = undefined
        return
      }
      pairing = res.status === 403 ? 'declined' : 'failed'
    } catch {
      pairing = 'failed'
    }
  }

  const base_state = (paired: boolean, extra: Partial<LinkState> = {}): LinkState => ({
    mode: 'sync',
    paired,
    deviceName: opts.deviceName,
    desktopName: DESKTOP_NAME,
    ...(pairing ? { pairing } : {}),
    ...extra
  })

  const guard = async <T>(fallback: T, fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn()
    } catch {
      return fallback
    }
  }

  async function pair(): Promise<{ code: string }> {
    const id = await identity()
    const res = await opts.transport.request(`${base}/extension/info`, { method: 'GET' })
    const info = JSON.parse(await res.text()) as { v?: unknown; publicKey?: unknown }
    if (info.v !== BRIDGE_VERSION || typeof info.publicKey !== 'string') {
      throw new Error('This version of Off Grid AI Desktop cannot pair with the extension.')
    }
    const ownKey = await exportPublicKey(id.keyPair.publicKey)
    const code = await pairingCode(ownKey, info.publicKey)
    pairing = 'waiting'
    // Completes when the user answers the desktop's dialog; state() reports progress.
    void finishPairing(id, info.publicKey, ownKey)
    return { code }
  }

  return {
    async state() {
      try {
        const s = (await rpc('state')) as { features?: unknown; desktopName?: unknown }
        const features = parseFeatures(s.features)
        return base_state(true, {
          ...(features ? { features } : {}),
          ...(typeof s.desktopName === 'string' ? { desktopName: s.desktopName } : {})
        })
      } catch {
        return base_state(false)
      }
    },

    pair,

    async vault(request: VaultRequest): Promise<VaultResponse> {
      if (request.type === 'pairingCode') {
        return { id: request.id, type: 'pairing', code: (await pair()).code }
      }
      try {
        const parsed = parseResponse(await rpc('vault', { request }))
        return (
          parsed ?? { id: request.id, type: 'error', message: 'Unexpected answer from the vault.' }
        )
      } catch (error) {
        if (error instanceof Unauthorized) {
          return request.type === 'status'
            ? { id: request.id, type: 'status', state: 'not_paired' }
            : { id: request.id, type: 'denied', reason: 'not_paired' }
        }
        const message = error instanceof Error ? error.message : 'failed'
        return message === 'pro_required' || message === 'vault_unavailable'
          ? { id: request.id, type: 'denied', reason: message }
          : { id: request.id, type: 'error', message }
      }
    },

    listConversations: () =>
      guard([] as DesktopConversation[], async () => {
        const list = await rpc('conversations.list')
        return (Array.isArray(list) ? list : [])
          .map(parseConversation)
          .filter((c): c is DesktopConversation => c !== null)
      }),

    async putConversation(conversation) {
      await rpc('conversations.put', { conversation })
    },

    async deleteConversation(id) {
      await rpc('conversations.delete', { id })
    },

    tools: () =>
      guard([] as DesktopTool[], async () => {
        const list = await rpc('tools.list')
        return (Array.isArray(list) ? list : [])
          .map(parseTool)
          .filter((t): t is DesktopTool => t !== null)
      }),

    async runTool(name, args): Promise<ToolRun> {
      try {
        const r = (await rpc('tools.run', { name, args })) as { ok?: unknown; output?: unknown }
        const output = typeof r.output === 'string' ? r.output : ''
        return r.ok === true ? { ok: true, output } : { ok: false, output }
      } catch (error) {
        return { ok: false, output: readable(error) }
      }
    },

    async latestTask(since): Promise<DesktopTaskState | null> {
      try {
        const r = (await rpc('tasks.latest', { since })) as {
          status?: unknown
          summary?: unknown
        } | null
        return r && typeof r.status === 'string'
          ? { status: r.status, summary: typeof r.summary === 'string' ? r.summary : '' }
          : null
      } catch {
        return null
      }
    },

    settings: <S extends SettingsSection>(section: S) =>
      guard(null, async () => (await rpc('settings.get', { section })) as SettingsBySection[S]),

    async setSettings<S extends SettingsSection>(section: S, patch: Record<string, unknown>) {
      try {
        return (await rpc('settings.set', { section, patch })) as SettingsBySection[S]
      } catch (error) {
        throw new Error(readable(error))
      }
    }
  }
}
