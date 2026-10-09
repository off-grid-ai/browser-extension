import { describe, expect, it, vi } from 'vitest'
import type { Transport } from '../gateway/client'
import { createStubLink } from './stub-link'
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

function memoryStore() {
  const m = new Map<string, unknown>()
  return {
    get: async (k: string) => m.get(k),
    set: async (k: string, v: unknown) => void m.set(k, v)
  }
}

const bridge = (): DesktopLink => ({
  ...unavailableLink('b'),
  state: async () => ({ mode: 'sync', paired: true, deviceName: 'b', desktopName: 'D' })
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
    const check = vi.fn(async () => true)
    const c = cached(check, () => t, { ttl: 100 })
    await c()
    await c()
    expect(check).toHaveBeenCalledTimes(1)
    t = 100
    await c()
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('asks again at once when the desktop address changes', async () => {
    let address = 'http://192.0.2.10:7878/v1'
    const check = vi.fn(async () => address.includes('192.0.2.20'))
    const c = cached(check, () => 0, { key: async () => address })
    expect(await c()).toBe(false)
    address = 'http://192.0.2.20:7878/v1'
    expect(await c()).toBe(true)
    expect(check).toHaveBeenCalledTimes(2)
  })
})

describe('createSelectingLink', () => {
  const opts = (up: boolean, demoOn: boolean) => ({
    bridge: bridge(),
    demo: () => createStubLink(memoryStore(), Date.now),
    bridgeUp: async () => up,
    demoEnabled: async () => demoOn,
    deviceName: 'Chrome'
  })

  it('uses the bridge whenever the desktop offers one', async () => {
    expect((await createSelectingLink(opts(true, true)).state()).mode).toBe('sync')
  })

  it('uses the demo desktop only when turned on', async () => {
    expect((await createSelectingLink(opts(false, true)).state()).mode).toBe('stub')
  })

  it('otherwise says the desktop is unavailable, and refuses honestly', async () => {
    const link = createSelectingLink(opts(false, false))
    expect(await link.state()).toMatchObject({ mode: 'unavailable', paired: false })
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

  it('switches to the bridge as soon as the desktop starts', async () => {
    let up = false
    const link = createSelectingLink({ ...opts(false, false), bridgeUp: async () => up })
    expect((await link.state()).mode).toBe('unavailable')
    up = true
    expect((await link.state()).mode).toBe('sync')
  })
})
