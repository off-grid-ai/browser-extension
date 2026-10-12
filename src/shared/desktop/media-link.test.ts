import { describe, it, expect, vi, afterEach } from 'vitest'
import { createDesktopMedia } from '../../../e2e/fixtures/desktop-media'
import { mediaLink, mediaResult } from './media-link'
import { ERROR_COPY, GENERIC_DESKTOP_ERROR } from './desktop-errors'
import { createSelectingLink, unavailableLink } from './select'
import {
  MAX_MODEL_ID_CHARS,
  MAX_VOICE_ID_CHARS,
  MAX_TRANSCRIBE_AUDIO_BYTES,
  MAX_SPEAK_TEXT_CHARS
} from '../bridge/limits'
import type { RpcMethod } from '../bridge/protocol'

const audio = (bytes: number) => `data:audio/webm;base64,${Buffer.alloc(bytes).toString('base64')}`
const calls = (link: ReturnType<typeof mediaLink>) => [
  () => link.modelInventory(),
  () => link.activateModel('stub-model', 'text'),
  () => link.voices(),
  () => link.transcribe(audio(1)),
  () => link.speak('hi')
]

afterEach(() => vi.unstubAllGlobals())
describe('sealed media link', () => {
  it('sends each method with exact params and never calls fetch or HTTP transport', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('Plain HTTP forbidden')
    })
    vi.stubGlobal('fetch', fetchSpy)
    const http = { request: vi.fn(fetchSpy) }
    const stub = createDesktopMedia()
    const rpc = vi.fn(async (method: RpcMethod, params: Record<string, unknown>) =>
      stub(method as Parameters<typeof stub>[0], params)
    )
    const link = mediaLink(rpc)
    const invoke = calls(link)
    for (const run of invoke) await run()
    await link.speak('**hello**', 'af_heart')
    expect(rpc.mock.calls).toEqual([
      ['models.inventory', {}],
      ['models.activate', { id: 'stub-model', kind: 'text' }],
      ['audio.voices', {}],
      ['audio.transcribe', { audio: 'AA==', mimeType: 'audio/webm' }],
      ['audio.speak', { text: 'hi' }],
      ['audio.speak', { text: 'hello', voice: 'af_heart' }]
    ])
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(http.request).not.toHaveBeenCalled()
  })
  it('accepts values at each cap and preserves UTF-16 text length', async () => {
    const rpc = vi.fn(async (method: RpcMethod) =>
      method === 'models.activate'
        ? { success: true }
        : method === 'audio.transcribe'
          ? { text: 'ok' }
          : { audio: 'AA==', mimeType: 'audio/wav' }
    )
    const link = mediaLink(rpc)
    await expect(link.activateModel('x'.repeat(MAX_MODEL_ID_CHARS), 'voice')).resolves.toBe(true)
    await expect(link.transcribe(audio(MAX_TRANSCRIBE_AUDIO_BYTES))).resolves.toBe('ok')
    await link.speak('😀'.repeat(MAX_SPEAK_TEXT_CHARS / 2), 'v'.repeat(MAX_VOICE_ID_CHARS))
    expect(rpc).toHaveBeenCalledTimes(3)
  })
  it('refuses caps with exact copy before any RPC, fetch or transport call', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const rpc = vi.fn()
    const link = mediaLink(rpc)
    for (const text of [
      'x'.repeat(MAX_SPEAK_TEXT_CHARS + 1),
      '😀'.repeat(MAX_SPEAK_TEXT_CHARS / 2 + 1)
    ]) {
      expect(await mediaResult(link.speak(text))).toMatchObject({
        ok: false,
        error: { message: 'This answer is too long to read aloud.' }
      })
    }
    expect(await mediaResult(link.transcribe(audio(MAX_TRANSCRIBE_AUDIO_BYTES + 1)))).toMatchObject(
      {
        ok: false,
        error: { message: 'That recording is too long to send. Keep it under about two minutes.' }
      }
    )
    await expect(link.activateModel('x'.repeat(MAX_MODEL_ID_CHARS + 1), 'text')).rejects.toThrow(
      'Invalid model'
    )
    await expect(link.speak('hi', 'v'.repeat(MAX_VOICE_ID_CHARS + 1))).rejects.toThrow(
      'Invalid voice'
    )
    expect(rpc).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it.each(['AB==', 'AAA', 'AA===', '!!!!', '', 'AA==\n', '=AAA'])(
    'refuses non-canonical base64 %j',
    async (b64) => {
      const rpc = vi.fn()
      await expect(mediaLink(rpc).transcribe(`data:audio/webm;base64,${b64}`)).rejects.toThrow()
      expect(rpc).not.toHaveBeenCalled()
    }
  )
  it.each(['data:image/png;base64,AA==', 'data:audio/flac;base64,AA==', 'https://x/audio'])(
    'refuses unsupported recording %s',
    async (value) => {
      const rpc = vi.fn()
      await expect(mediaLink(rpc).transcribe(value)).rejects.toThrow()
      expect(rpc).not.toHaveBeenCalled()
    }
  )
  it.each([null, [], {}, { text: 3 }, { audio: 'AB==', mimeType: 'audio/wav' }])(
    'rejects malformed replies %j for all methods',
    async (reply) => {
      const link = mediaLink(async () => reply)
      for (const run of calls(link)) await expect(run()).rejects.toThrow(/Malformed/)
    }
  )
  it('preserves refusal messages and handles unknown failures', async () => {
    expect(await mediaResult(Promise.resolve('ok'))).toEqual({ ok: true, value: 'ok' })
    expect(await mediaResult(Promise.reject(new Error('Model is not installed')))).toMatchObject({
      ok: false,
      error: { message: 'Model is not installed' }
    })
    expect(await mediaResult(Promise.reject('oops'))).toMatchObject({
      ok: false,
      error: { message: GENERIC_DESKTOP_ERROR }
    })
  })
  it.each([
    'pro_required',
    'models_unavailable',
    'audio_unavailable',
    'invalid',
    'invalid audio base64',
    'invalid audio mimeType',
    'invalid voice',
    'tool_unavailable',
    'chats_unavailable'
  ] as const)('maps Desktop refusal %s to plain-language copy', async (code) => {
    for (const error of [code, new Error(code)]) {
      expect(await mediaResult(Promise.reject(error))).toEqual({
        ok: false,
        error: { kind: 'generation-failed', retryable: false, message: ERROR_COPY[code] }
      })
    }
  })
  it.each([null, undefined, {}, new Error('')])('handles an empty failure %j', async (error) => {
    expect(await mediaResult(Promise.reject(error))).toMatchObject({
      ok: false,
      error: { message: GENERIC_DESKTOP_ERROR }
    })
  })
  it('delegates all five methods through selection and refuses when Desktop is absent', async () => {
    const bridge = {
      ...unavailableLink('test'),
      ...mediaLink(async (method, params) =>
        createDesktopMedia()(method as Parameters<ReturnType<typeof createDesktopMedia>>[0], params)
      )
    }
    let up = true
    const link = createSelectingLink({
      bridge,
      bridgeUp: async () => up,
      hasPairing: async () => true,
      deviceName: 'test'
    })
    for (const run of calls(link)) await run()
    up = false
    for (const run of calls(link)) await expect(run()).rejects.toThrow(/not running/)
  })
})
