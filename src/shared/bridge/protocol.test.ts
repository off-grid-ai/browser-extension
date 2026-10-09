import { describe, expect, it } from 'vitest'
import {
  deriveSessionKey,
  exportPublicKey,
  fromBase64,
  generateKeyPair,
  importPublicKey,
  isExtensionOrigin,
  MAX_SKEW_MS,
  open,
  pairingCode,
  parseEnvelope,
  parsePairRequest,
  parseRpcRequest,
  parseRpcResponse,
  ReplayGuard,
  requestAad,
  responseAad,
  seal,
  toBase64
} from './protocol'

async function pairOfSides(deviceId = 'device-123456') {
  const ext = await generateKeyPair()
  const desk = await generateKeyPair()
  const extPub = await exportPublicKey(ext.publicKey)
  const deskPub = await exportPublicKey(desk.publicKey)
  const extKey = await deriveSessionKey(
    ext.privateKey,
    (await importPublicKey(deskPub)) as CryptoKey,
    deviceId
  )
  const deskKey = await deriveSessionKey(
    desk.privateKey,
    (await importPublicKey(extPub)) as CryptoKey,
    deviceId
  )
  return { extPub, deskPub, extKey, deskKey, desk }
}

describe('key exchange', () => {
  it('derives the same session key on both sides: what one seals the other opens', async () => {
    const { extKey, deskKey } = await pairOfSides()
    const sealed = await seal(extKey, requestAad('device-123456'), { hello: 'desktop' })
    expect(await open(deskKey, requestAad('device-123456'), sealed)).toEqual({ hello: 'desktop' })
  })

  it('a third party with its own key cannot open the traffic', async () => {
    const { extKey, deskPub } = await pairOfSides()
    const intruder = await generateKeyPair()
    const wrong = await deriveSessionKey(
      intruder.privateKey,
      (await importPublicKey(deskPub)) as CryptoKey,
      'device-123456'
    )
    const sealed = await seal(extKey, 'x', { secret: 'chat' })
    expect(await open(wrong, 'x', sealed)).toBeNull()
  })

  it('binds the key to the device id', async () => {
    const ext = await generateKeyPair()
    const desk = await generateKeyPair()
    const deskPub = (await importPublicKey(await exportPublicKey(desk.publicKey))) as CryptoKey
    const extPub = (await importPublicKey(await exportPublicKey(ext.publicKey))) as CryptoKey
    const a = await deriveSessionKey(ext.privateKey, deskPub, 'device-aaaaaaaa')
    const b = await deriveSessionKey(desk.privateKey, extPub, 'device-bbbbbbbb')
    expect(await open(b, 'x', await seal(a, 'x', 1))).toBeNull()
  })

  it('keeps the private key unreadable', async () => {
    const { desk } = await pairOfSides()
    await expect(crypto.subtle.exportKey('jwk', desk.privateKey)).rejects.toThrow()
  })

  it.each(['', 'not base64!', toBase64(new Uint8Array(33)), toBase64(new Uint8Array(65))])(
    'refuses a malformed public key %#',
    async (b64) => {
      expect(await importPublicKey(b64)).toBeNull()
    }
  )
})

describe('seal / open', () => {
  it('refuses tampering, the wrong context, and garbage', async () => {
    const { extKey, deskKey } = await pairOfSides()
    const sealed = await seal(extKey, 'ctx', { a: 1 })
    const bytes = fromBase64(sealed.c) as Uint8Array
    bytes[0] = (bytes[0] ?? 0) ^ 1
    expect(await open(deskKey, 'ctx', { n: sealed.n, c: toBase64(bytes) })).toBeNull()
    expect(await open(deskKey, 'other', sealed)).toBeNull()
    expect(await open(deskKey, 'ctx', { n: 'short', c: sealed.c })).toBeNull()
    expect(await open(deskKey, 'ctx', { n: toBase64(new Uint8Array(8)), c: sealed.c })).toBeNull()
  })

  it('uses a fresh nonce every time, so identical messages look different', async () => {
    const { extKey } = await pairOfSides()
    const a = await seal(extKey, 'x', 'same')
    const b = await seal(extKey, 'x', 'same')
    expect(a.n).not.toBe(b.n)
    expect(a.c).not.toBe(b.c)
  })

  it('response context is bound to the request id', () => {
    expect(responseAad('d', 'r1')).not.toBe(responseAad('d', 'r2'))
  })
})

describe('pairingCode', () => {
  it('is the same six words on both sides, whatever the order', async () => {
    const { extPub, deskPub } = await pairOfSides()
    const a = await pairingCode(extPub, deskPub)
    expect(a).toBe(await pairingCode(deskPub, extPub))
    expect(a.split('-')).toHaveLength(6)
  })

  it('changes if anyone substitutes a key (the man-in-the-middle shows)', async () => {
    const { extPub, deskPub } = await pairOfSides()
    const intruder = await exportPublicKey((await generateKeyPair()).publicKey)
    expect(await pairingCode(extPub, intruder)).not.toBe(await pairingCode(extPub, deskPub))
  })
})

describe('wire validation', () => {
  const now = 1_000_000

  it('parses an envelope and refuses a bad one', () => {
    expect(parseEnvelope({ v: 1, d: 'device-123456', n: 'a', c: 'b', extra: 1 })).toEqual({
      v: 1,
      d: 'device-123456',
      n: 'a',
      c: 'b'
    })
    for (const bad of [
      null,
      { v: 2, d: 'device-123456', n: 'a', c: 'b' },
      { v: 1, d: '../etc', n: 'a', c: 'b' },
      { v: 1, d: 'device-123456', n: 1, c: 'b' }
    ]) {
      expect(parseEnvelope(bad)).toBeNull()
    }
  })

  it('accepts a fresh, known request and refuses stale, unknown or malformed ones', () => {
    const ok = { id: 'req-12345678', ts: now, method: 'tools.list', params: {} }
    expect(parseRpcRequest(ok, now)).toEqual(ok)
    expect(parseRpcRequest({ ...ok, params: undefined }, now)).toEqual(ok)
    expect(parseRpcRequest({ ...ok, ts: now - MAX_SKEW_MS - 1 }, now)).toBeNull()
    expect(parseRpcRequest({ ...ok, ts: now + MAX_SKEW_MS + 1 }, now)).toBeNull()
    expect(parseRpcRequest({ ...ok, method: 'shell.exec' }, now)).toBeNull()
    expect(parseRpcRequest({ ...ok, params: [] }, now)).toBeNull()
    expect(parseRpcRequest({ ...ok, id: 'x' }, now)).toBeNull()
    expect(parseRpcRequest('nope', now)).toBeNull()
  })

  it('matches a response to its request', () => {
    expect(parseRpcResponse({ id: 'r', ok: true, result: 5 }, 'r')).toEqual({
      id: 'r',
      ok: true,
      result: 5
    })
    expect(parseRpcResponse({ id: 'r', ok: false, error: 'no' }, 'r')).toEqual({
      id: 'r',
      ok: false,
      error: 'no'
    })
    expect(parseRpcResponse({ id: 'other', ok: true }, 'r')).toBeNull()
    expect(parseRpcResponse({ id: 'r', ok: false }, 'r')).toBeNull()
    expect(parseRpcResponse(null, 'r')).toBeNull()
  })
})

describe('ReplayGuard', () => {
  it('accepts an id once and forgets it after the window', () => {
    const guard = new ReplayGuard()
    expect(guard.accept('a', 0)).toBe(true)
    expect(guard.accept('a', 10)).toBe(false)
    expect(guard.accept('a', MAX_SKEW_MS * 3)).toBe(true)
  })
})

describe('pairing request and origin', () => {
  it('cleans the device name and requires a key', () => {
    expect(
      parsePairRequest({ v: 1, publicKey: 'k', deviceName: ' Chrome <script> on Mac ' })
    ).toEqual({
      v: 1,
      publicKey: 'k',
      deviceName: 'Chrome script on Mac'
    })
    expect(parsePairRequest({ v: 1, publicKey: 'k', deviceName: '<<>>' })).toBeNull()
    expect(parsePairRequest({ v: 1, deviceName: 'x' })).toBeNull()
    expect(parsePairRequest({ v: 1, publicKey: 'k', deviceName: 3 })).toBeNull()
    expect(parsePairRequest(null)).toBeNull()
  })

  it('lets only browser extensions pair, never a web page', () => {
    expect(isExtensionOrigin('chrome-extension://abcdefghijklmnop')).toBe(true)
    expect(isExtensionOrigin('moz-extension://1234abcd-12ab-34cd-56ef-1234567890ab')).toBe(true)
    for (const o of [
      'https://evil.example',
      'http://127.0.0.1:7878',
      'null',
      undefined,
      'chrome-extension://x'
    ]) {
      expect(isExtensionOrigin(o)).toBe(false)
    }
  })
})

describe('base64', () => {
  it('round-trips and refuses invalid input', () => {
    expect(fromBase64(toBase64(new Uint8Array([0, 255, 7])))).toEqual(new Uint8Array([0, 255, 7]))
    expect(fromBase64('abc')).toBeNull()
  })
})
