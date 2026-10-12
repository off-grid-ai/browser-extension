import { describe, expect, it, vi } from 'vitest'
import { exportPublicKey, generateKeyPair } from '../bridge/protocol'
import { panelGate } from '../../sidepanel/panel-gate'
import { createBridgeLink } from './bridge-link'
import type { Transport } from '../gateway/client'
import type { DesktopLink } from './link'
import {
  cached,
  createSelectingLink,
  probeBridge,
  UNAVAILABLE_MESSAGE,
  unavailableLink
} from './select'

const reply = (status: number, text: string): Transport => ({
  request: async () => ({ ok: status < 300, status, text: async () => text, async *stream() {} })
})

const bridge = (): DesktopLink => ({
  ...unavailableLink('b'),
  pair: async () => ({ code: 'test-code' }),
  state: async () => ({
    mode: 'sync',
    definitive: true,
    paired: true,
    deviceName: 'b',
    desktopName: 'D'
  })
})

describe('probeBridge', () => {
  it('is up only for a desktop speaking our protocol version', async () => {
    expect(await probeBridge(reply(200, '{"v":1,"publicKey":"k"}'))()).toBe(true)
    expect(await probeBridge(reply(200, '{"v":2}'))()).toBe(false)
    expect(await probeBridge(reply(404, 'not found'))()).toBe(false)
    expect(await probeBridge(reply(200, 'not json'))()).toBe(false)
    const down: Transport = { request: () => Promise.reject(new Error('refused')) }
    expect(await probeBridge(down)()).toBe(false)
  })
})

describe('cached', () => {
  it('asks once per window', async () => {
    let t = 0
    let reachable = true
    const check = async () => reachable
    const c = cached(check, () => t, { ttl: 100 })
    expect(await c()).toBe(true)
    reachable = false
    expect(await c()).toBe(true)
    t = 100
    expect(await c()).toBe(false)
  })

  it('asks again at once when the desktop address changes', async () => {
    let address = 'http://192.0.2.10:7878/v1'
    const check = async () => address.includes('192.0.2.20')
    const c = cached(check, () => 0, { key: async () => address })
    expect(await c()).toBe(false)
    address = 'http://192.0.2.20:7878/v1'
    expect(await c()).toBe(true)
  })
})

describe('createSelectingLink', () => {
  it('reports unavailable state with the supplied device name', async () => {
    expect(await unavailableLink('Test browser').state()).toEqual({
      mode: 'unavailable',
      definitive: false,
      paired: false,
      deviceName: 'Test browser',
      desktopName: 'Off Grid AI Desktop'
    })
  })

  const opts = (up: boolean) => ({
    bridge: bridge(),
    bridgeUp: async () => up,
    hasPairing: async () => true,
    deviceName: 'Chrome'
  })

  it('uses the bridge whenever the desktop offers one', async () => {
    expect((await createSelectingLink(opts(true)).state()).mode).toBe('sync')
  })

  it('reports unavailable state and refuses operations when Desktop is unavailable', async () => {
    const link = createSelectingLink(opts(false))
    expect(await link.state()).toMatchObject({
      mode: 'unavailable',
      definitive: false,
      paired: false
    })
    expect(await link.vault({ id: 'v1', type: 'status' })).toEqual({
      id: 'v1',
      type: 'denied',
      reason: 'desktop_unavailable'
    })
    expect(await link.listConversations()).toEqual([])
    expect(await link.tools()).toEqual([])
    expect(await link.runTool('x', {})).toEqual({ ok: false, output: UNAVAILABLE_MESSAGE })
    await expect(link.pair()).rejects.toThrow(UNAVAILABLE_MESSAGE)
    await expect(link.deleteConversation('x')).rejects.toThrow(UNAVAILABLE_MESSAGE)
    await expect(
      link.putConversation({
        id: 'c',
        title: '',
        createdAt: 0,
        updatedAt: 0,
        origin: 'browser',
        turns: []
      })
    ).rejects.toThrow(UNAVAILABLE_MESSAGE)
  })

  it.each([false, true])(
    'reports unavailable state with stored keys = %s while offline',
    async (hasKeys) => {
      const keyPair = await generateKeyPair(false)
      const identity = hasKeys
        ? {
            keyPair,
            deviceId: 'device000001',
            desktopKey: await exportPublicKey(keyPair.publicKey)
          }
        : null
      const request = vi.fn().mockRejectedValue(new Error('Connection refused'))
      const bridgeUp = vi.fn().mockResolvedValue(false)
      const desktopBridge = createBridgeLink({
        transport: { request },
        keys: { load: async () => identity, save: async () => undefined },
        deviceName: 'Chrome',
        now: Date.now,
        newId: () => 'req00000001'
      })
      const link = createSelectingLink({
        bridge: desktopBridge,
        hasPairing: () => desktopBridge.hasPairing(),
        bridgeUp,
        deviceName: 'Chrome'
      })
      const state = await link.state()
      expect(state).toEqual({
        mode: 'unavailable',
        definitive: !hasKeys,
        paired: false,
        deviceName: 'Chrome',
        desktopName: 'Off Grid AI Desktop'
      })
      expect(panelGate('pending', state)).toBe(hasKeys ? 'pending' : 'setup')
      expect(panelGate('chat', state)).toBe(hasKeys ? 'chat' : 'setup')
      expect(bridgeUp).toHaveBeenCalledOnce()
      expect(request).not.toHaveBeenCalled()
    }
  )

  it('reports a definitive unpaired answer when the probe is up without keys', async () => {
    const desktopBridge = createBridgeLink({
      transport: reply(200, '{"v":1}'),
      keys: { load: async () => null, save: async () => undefined },
      deviceName: 'Chrome',
      now: Date.now,
      newId: () => 'req00000001'
    })
    const hasPairing = vi.fn(() => desktopBridge.hasPairing())
    const link = createSelectingLink({
      bridge: desktopBridge,
      bridgeUp: async () => true,
      hasPairing,
      deviceName: 'Chrome'
    })
    expect(await link.state()).toMatchObject({ mode: 'sync', paired: false, definitive: true })
    expect(hasPairing).not.toHaveBeenCalled()
  })

  it('switches to the bridge as soon as the desktop starts', async () => {
    let up = false
    const link = createSelectingLink({ ...opts(false), bridgeUp: async () => up })
    await expect(link.pair()).rejects.toThrow(UNAVAILABLE_MESSAGE)
    up = true
    expect(await link.pair()).toEqual({ code: 'test-code' })
  })
})
