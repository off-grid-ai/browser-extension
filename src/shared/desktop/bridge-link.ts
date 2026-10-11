import { DesktopRequestError } from './link'
import { chatLink } from './chat-link'
// The real desktop link: a private, paired, end-to-end sealed channel to Off Grid AI Desktop's
// extension bridge (desktop src/main/extension-bridge/, protocol in shared/bridge/protocol.ts).
//
// Pure apart from injected transport and key storage, so the whole client is tested in-process
// against the real bridge service. What this browser can do follows what the desktop reports:
// all extension features need Pro. Pairing and status remain available.

import type { Transport } from '../gateway/client'
import { parseTaskState } from './task-state'
import { parseFeatures, parseTool } from './wire'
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
import {
  DesktopLinkError,
  type DesktopConversation,
  type DesktopLink,
  type DesktopTool,
  type DesktopTaskState,
  type LinkState,
  type ToolRun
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
class PairingRejected extends Unauthorized {}

const NOT_PAIRED_ROLE = 'Pair this browser with Off Grid AI Desktop to change task models.'

/** The desktop answers with short codes; these are what a person (or the model) reads. */
const ERROR_COPY: Record<string, string> = {
  pro_required: 'The browser extension needs Off Grid AI Pro on the desktop.',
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

export function createBridgeLink(
  opts: BridgeLinkOptions
): DesktopLink & { hasPairing(): Promise<boolean> } {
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
      throw new PairingRejected()
    }
    const reply = parseRpcResponse(
      res.ok ? await open(key, responseAad(paired.deviceId, requestId), JSON.parse(text)) : null,
      requestId
    )
    if (!reply) {
      throw new Error('The desktop sent an answer that could not be verified.')
    }
    if (!reply.ok) {
      throw new DesktopRequestError(reply.error)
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
    definitive: true,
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
    ...chatLink(rpc),
    async hasPairing() {
      const id = await opts.keys.load()
      return Boolean(id?.deviceId && id.desktopKey)
    },
    async state() {
      try {
        const id = await opts.keys.load()
        if (!id?.deviceId || !id.desktopKey) {
          return base_state(false)
        }
        const s = (await rpc('state')) as { features?: unknown; desktopName?: unknown }
        const features = parseFeatures(s.features)
        return base_state(true, {
          ...(features ? { features } : {}),
          ...(typeof s.desktopName === 'string' ? { desktopName: s.desktopName } : {})
        })
      } catch (error) {
        return base_state(false, { definitive: error instanceof PairingRejected })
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
      try {
        await rpc('conversations.put', { conversation })
      } catch (error) {
        // The desktop names a refused edit as a conflict; anything else is a failed send.
        if (error instanceof Error && /conflict/i.test(error.message)) {
          throw new DesktopLinkError('conflict', error.message)
        }
        throw error
      }
    },
    async deleteConversation(id) {
      await rpc('conversations.delete', { id })
    },
    tools: (task) =>
      guard([] as DesktopTool[], async () => {
        const list = await rpc('tools.list', task === undefined ? {} : { task })
        return (Array.isArray(list) ? list : [])
          .map(parseTool)
          .filter((t): t is DesktopTool => t !== null)
      }),
    async runTool(name, args, tabId): Promise<ToolRun> {
      try {
        const r = (await rpc('tools.run', {
          name,
          args,
          ...(tabId === undefined ? {} : { tabId })
        })) as { ok?: unknown; output?: unknown; taskId?: unknown }
        const output = typeof r.output === 'string' ? r.output : ''
        const taskId = typeof r.taskId === 'string' && r.taskId ? r.taskId : undefined
        return r.ok === true
          ? { ok: true, output, ...(taskId ? { taskId } : {}) }
          : { ok: false, output }
      } catch (error) {
        return { ok: false, output: readable(error) }
      }
    },
    async latestTask(since, taskId): Promise<DesktopTaskState | null> {
      try {
        return parseTaskState(
          await rpc('tasks.latest', { since, ...(taskId === undefined ? {} : { taskId }) })
        )
      } catch {
        return null
      }
    },

    async setTaskRole(task, role, modelId) {
      try {
        await rpc('models.setTaskRole', { task, role, modelId })
      } catch (error) {
        throw error instanceof Unauthorized
          ? new DesktopLinkError('not_paired', NOT_PAIRED_ROLE)
          : error
      }
    },

    async stopTask(taskId): Promise<boolean> {
      try {
        return (await rpc('tasks.stop', { taskId })) === true
      } catch {
        return false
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
