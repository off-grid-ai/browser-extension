import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTransport } from '../../background/transport'
import {
  contextOptions,
  NUMERIC_SETTINGS,
  parseSettings,
  parseVoices,
  patchReloads,
  sanitizePatch,
  SettingsClient
} from './settings'

// The shape desktop llm.ts getSettings() returns. A contract guard: a renamed field here
// would silently drop a control from the panel.
const DESKTOP_SETTINGS = {
  temperature: 0.7,
  ctxSize: 16384,
  topP: 0.95,
  topK: 40,
  minP: 0.05,
  repeatPenalty: 1.1,
  maxTokens: 0,
  maxToolCalls: 8,
  reasoningBudget: -1,
  systemPrompt: 'Be brief.',
  kvCacheType: 'q8_0',
  flashAttn: true,
  gpuLayers: 99,
  threads: 0,
  batchSize: 512,
  speculativeDecoding: 'off',
  performanceMode: 'balanced',
  effectiveCtxSize: 16384,
  modelMaxCtx: 32768,
  gpuAccelerator: 'metal'
}

describe('parseSettings', () => {
  it('reads every control the panel renders', () => {
    expect(parseSettings(JSON.stringify(DESKTOP_SETTINGS))).toEqual({
      temperature: 0.7,
      topP: 0.95,
      topK: 40,
      minP: 0.05,
      repeatPenalty: 1.1,
      gpuLayers: 99,
      threads: 0,
      batchSize: 512,
      ctxSize: 16384,
      maxTokens: 0,
      modelMaxCtx: 32768,
      systemPrompt: 'Be brief.',
      kvCacheType: 'q8_0',
      flashAttn: true
    })
  })

  it('drops wrong types and unknown enum values', () => {
    expect(
      parseSettings('{"temperature":"hot","kvCacheType":"q2","flashAttn":"yes","modelMaxCtx":null}')
    ).toEqual({})
  })
})

describe('sanitizePatch', () => {
  it('clamps out-of-range numbers to the slider range', () => {
    expect(sanitizePatch({ temperature: 40, topK: -3 })).toEqual({ temperature: 1.5, topK: 0 })
  })

  it('snaps to the step', () => {
    expect(sanitizePatch({ temperature: 0.73, batchSize: 500 })).toEqual({
      temperature: 0.75,
      batchSize: 512
    })
  })

  it('keeps valid enums, booleans, context and max output', () => {
    expect(
      sanitizePatch({ kvCacheType: 'q4_0', flashAttn: false, ctxSize: 8192.4, maxTokens: 1024 })
    ).toEqual({
      kvCacheType: 'q4_0',
      flashAttn: false,
      ctxSize: 8192,
      maxTokens: 1024
    })
  })

  it('drops nonsense', () => {
    const bad = { kvCacheType: 'q2', ctxSize: 10, maxTokens: -1, temperature: Number.NaN } as never
    expect(sanitizePatch(bad)).toEqual({})
  })

  it('caps the system prompt', () => {
    expect(sanitizePatch({ systemPrompt: 'x'.repeat(30_000) }).systemPrompt).toHaveLength(20_000)
  })
})

describe('patchReloads', () => {
  it.each([
    { gpuLayers: 10 },
    { ctxSize: 8192 },
    { kvCacheType: 'f16' as const },
    { flashAttn: true }
  ])('%j restarts the model', (patch) => {
    expect(patchReloads(patch)).toBe(true)
  })

  it('sampling changes do not', () => {
    expect(patchReloads({ temperature: 0.2, systemPrompt: 'x' })).toBe(false)
  })

  it('marks the advanced sliders as reloading', () => {
    expect(NUMERIC_SETTINGS.filter((s) => s.reloads).map((s) => s.key)).toEqual([
      'gpuLayers',
      'threads',
      'batchSize'
    ])
  })
})

describe('contextOptions', () => {
  it('offers sizes up to the trained maximum', () => {
    expect(contextOptions(16384)).toEqual([4096, 8192, 16384])
  })

  it('offers everything when the maximum is unknown', () => {
    expect(contextOptions(undefined)).toHaveLength(6)
  })
})

describe('parseVoices', () => {
  it('reads the voice list', () => {
    expect(parseVoices('{"voices":["af_heart","",3,"bm_george"]}')).toEqual([
      'af_heart',
      'bm_george'
    ])
    expect(parseVoices('{}')).toEqual([])
  })
})

describe('SettingsClient over real HTTP', () => {
  let server: Server | null = null
  let posted = ''

  afterEach(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()))
    server = null
  })

  async function serve(): Promise<SettingsClient> {
    server = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c.toString()))
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' })
        if (req.url === '/v1/settings' && req.method === 'POST') {
          posted = body
          res.end(
            JSON.stringify({
              success: true,
              settings: { ...DESKTOP_SETTINGS, ...JSON.parse(body) }
            })
          )
        } else if (req.url === '/v1/settings') {
          res.end(JSON.stringify(DESKTOP_SETTINGS))
        } else {
          res.end(JSON.stringify({ voices: ['af_heart'] }))
        }
      })
    })
    await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()))
    return new SettingsClient(
      fetchTransport,
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
    )
  }

  it('reads, writes a sanitized patch, and returns the applied settings', async () => {
    const client = await serve()
    const got = await client.get()
    expect(got.ok && got.value.temperature).toBe(0.7)
    const updated = await client.update({ temperature: 9 })
    expect(JSON.parse(posted)).toEqual({ temperature: 1.5 })
    expect(updated.ok && updated.value.temperature).toBe(1.5)
    const voices = await client.voices()
    expect(voices.ok && voices.value).toEqual(['af_heart'])
  })
})
