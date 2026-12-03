import { DesktopRequestError } from './link'
import { Unauthorized } from './desktop-errors'
import { parseFeatures } from './wire'
import { pairingEnd } from './pairing-end'
import { chatLink } from './chat-link'
import { bridgeRequests } from './bridge-requests'
// The real desktop link: a private, paired, end-to-end sealed channel to Off Grid AI Desktop's
// extension bridge (desktop src/main/extension-bridge/, protocol in shared/bridge/protocol.ts).
//
// Pure apart from injected transport and key storage, so the whole client is tested in-process
// against the real bridge service. What this browser can do follows what the desktop reports:
// all extension features need Pro. Pairing and status remain available.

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
import { type DesktopLink, type LinkState } from './link'

/**
 * What this browser keeps: its own key pair (private key non-extractable) and its pairing.
 * `deviceId` and `desktopKey` are the desktop it talks to now. `desktops` remembers every desktop
 * it has paired with, by that desktop's public key, so a different Off Grid AI Desktop answering
 * on the same address (the installed app and a dev build take turns on :7878) never needs a new
 * pairing once each has one.
 */
export interface BridgeIdentity {
  readonly keyPair: CryptoKeyPair
  readonly deviceId?: string
  readonly desktopKey?: string
  readonly desktops?: Readonly<Record<string, string>>
}

/** Every desktop this browser is paired with, the current one included. */
function knownDesktops(id: BridgeIdentity): Record<string, string> {
  return {
    ...id.desktops,
    ...(id.deviceId && id.desktopKey ? { [id.desktopKey]: id.deviceId } : {})
  }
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

class PairingRejected extends Unauthorized {}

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

  /**
   * The desktop refused this browser. If another desktop now answers on this address and this
   * browser paired with it before, talk to that one instead ('switched'). The same desktop
   * refusing it removed it there ('removed'). A desktop it never met just needs pairing ('new').
   */
  async function switchDesktop(
    id: BridgeIdentity
  ): Promise<'switched' | 'removed' | 'new' | 'unknown'> {
    let publicKey: unknown
    try {
      const res = await opts.transport.request(`${base}/extension/info`, { method: 'GET' })
      publicKey = res.ok
        ? (JSON.parse(await res.text()) as { publicKey?: unknown }).publicKey
        : null
    } catch {
      return 'unknown'
    }
    if (typeof publicKey !== 'string') {
      return 'unknown'
    }
    const desktops = knownDesktops(id)
    if (publicKey === id.desktopKey) {
      // This very desktop refused it: it was removed there, so stop offering that pairing.
      const { [publicKey]: _removed, ...rest } = desktops
      await opts.keys.save({ keyPair: id.keyPair, desktops: rest })
      return 'removed'
    }
    const deviceId = desktops[publicKey]
    sessionKey = null
    if (!deviceId) {
      // This desktop has not been paired yet. Drop the active pairing, keep the others. Read it
      // again first: a pairing with this desktop may have finished meanwhile, and stays.
      const latest = await opts.keys.load()
      if (latest?.deviceId && latest.desktopKey === id.desktopKey) {
        await opts.keys.save({ keyPair: latest.keyPair, desktops: knownDesktops(latest) })
      }
      return 'new'
    }
    await opts.keys.save({ keyPair: id.keyPair, deviceId, desktopKey: publicKey, desktops })
    return 'switched'
  }

  async function rpc(
    method: RpcMethod,
    params: Record<string, unknown> = {},
    switched = false
  ): Promise<unknown> {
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
      const outcome = switched ? 'removed' : await switchDesktop(id)
      if (outcome === 'switched') {
        return rpc(method, params, true)
      }
      throw outcome === 'new' ? new Unauthorized() : new PairingRejected()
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
      const body = JSON.parse(await res.text()) as { deviceId?: unknown; error?: unknown }
      if (res.ok && typeof body.deviceId === 'string') {
        const desktops = {
          ...knownDesktops((await opts.keys.load()) ?? id),
          [desktopKey]: body.deviceId
        }
        await opts.keys.save({ keyPair: id.keyPair, deviceId: body.deviceId, desktopKey, desktops })
        sessionKey = null
        pairing = undefined
        return
      }
      pairing = pairingEnd(res.status, body.error)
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

  const requests = bridgeRequests(rpc, pair)
  return {
    ...chatLink(rpc),
    async hasPairing() {
      const id = await opts.keys.load()
      return Boolean(id?.deviceId && id.desktopKey)
    },
    async state() {
      try {
        const id = await opts.keys.load()
        const remembered = id && Object.keys(knownDesktops(id)).length > 0
        if (!id?.deviceId || !id.desktopKey) {
          // Paired with a desktop before, though not the last one: it may be the one answering now.
          if (!remembered || (await switchDesktop(id)) !== 'switched') {
            return base_state(false)
          }
        }
        const s = (await rpc('state')) as { features?: unknown; desktopName?: unknown }
        const features = parseFeatures(s.features)
        return base_state(true, {
          ...(features ? { features } : {}),
          ...(typeof s.desktopName === 'string' ? { desktopName: s.desktopName } : {})
        })
      } catch (error) {
        // A desktop this browser never met answered: it just asks to pair.
        if (error instanceof Unauthorized && !(error instanceof PairingRejected)) {
          return base_state(false)
        }
        // A refused pairing is the desktop's own answer: this browser was removed there.
        const removed = error instanceof PairingRejected
        return base_state(false, { definitive: removed, ...(removed ? { removed } : {}) })
      }
    },
    pair,
    async unpair() {
      const id = await opts.keys.load()
      // Desktop drops this browser from its list when it answers; it is forgotten here either way.
      await rpc('unpair').catch(() => undefined)
      if (id) {
        // Forget only this desktop: a pairing with another one stays.
        const { [id.desktopKey ?? '']: _gone, ...desktops } = knownDesktops(id)
        await opts.keys.save({ keyPair: id.keyPair, desktops })
      }
      sessionKey = null
      pairing = undefined
    },
    ...requests,
    // Only a desktop that announces it: an older one answers the unknown method as unauthorized.
    async watchSettings(since) {
      try {
        const state = (await rpc('state')) as { features?: unknown }
        if (parseFeatures(state.features)?.settingsWatch !== true) {
          return null
        }
      } catch {
        return null
      }
      return requests.watchSettings(since)
    }
  }
}
