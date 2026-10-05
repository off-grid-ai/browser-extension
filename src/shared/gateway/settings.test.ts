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
import {
  draftModelOptions,
  reasoningBudgetLabel,
  reasoningBudgetOptions,
  speculativeChange,
  requestOptions,
  agentOptions,
  AGENT_MAX_TOKENS,
  AGENT_TEMPERATURE,
  speculativeOptions,
  withBudgetFit
} from './text-settings'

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
  reasoningBudget: 2048,
  systemPrompt: 'Be brief.',
  kvCacheType: 'q8_0',
  flashAttn: true,
  gpuLayers: 99,
  threads: 0,
  batchSize: 512,
  speculativeDecoding: 'dflash',
  draftModel: 'qwen-dflash.gguf',
  supportsMtp: false,
  compatibleDraftModels: [],
  compatibleDflashModels: ['qwen-dflash.gguf', '../escape.gguf'],
  performanceMode: 'balanced',
  effectiveCtxSize: 16384,
  modelMaxCtx: 32768,
  gpuAccelerator: 'metal'
}

describe('parseSettings', () => {
  it('reads every control the panel renders', () => {
    expect(parseSettings(JSON.stringify(DESKTOP_SETTINGS))).toEqual({
      temperature: 0.7,
      maxToolCalls: 8,
      reasoningBudget: 2048,
      speculativeDecoding: 'dflash',
      draftModel: 'qwen-dflash.gguf',
      supportsMtp: false,
      compatibleDraftModels: [],
      compatibleDflashModels: ['qwen-dflash.gguf'],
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

describe('thinking budget', () => {
  it('labels budgets as the desktop does', () => {
    expect([0, 512, 2048].map(reasoningBudgetLabel)).toEqual([
      'Auto (unrestricted)',
      '512 tokens',
      '2K tokens'
    ])
  })

  it('offers only budgets that fit inside Max output, or the context when that is Auto', () => {
    expect(reasoningBudgetOptions({ maxTokens: 1024 })).toEqual([0, 512, 1024])
    expect(reasoningBudgetOptions({ maxTokens: 0, ctxSize: 4096 })).toEqual([
      0, 512, 1024, 2048, 4096
    ])
    expect(reasoningBudgetOptions({})).toHaveLength(6)
  })

  it('lowers thinking when Max output shrinks under it, and leaves it otherwise', () => {
    expect(withBudgetFit({ reasoningBudget: 4096 }, { maxTokens: 1024 })).toEqual({
      maxTokens: 1024,
      reasoningBudget: 1024
    })
    expect(withBudgetFit({ reasoningBudget: 512 }, { maxTokens: 1024 })).toEqual({
      maxTokens: 1024
    })
    expect(withBudgetFit({ reasoningBudget: 0 }, { ctxSize: 4096 })).toEqual({ ctxSize: 4096 })
  })

  it('sends only a budget the desktop offers', () => {
    expect(sanitizePatch({ reasoningBudget: 2048 })).toEqual({ reasoningBudget: 2048 })
    expect(sanitizePatch({ reasoningBudget: 777 })).toEqual({})
  })
})

describe('speculative decoding', () => {
  const s = {
    supportsMtp: false,
    compatibleDraftModels: [],
    compatibleDflashModels: ['dflash.gguf']
  }

  it('offers each mode, usable only when the model allows it', () => {
    expect(speculativeOptions(s)).toEqual([
      { value: 'off', label: 'Off', disabled: false },
      { value: 'ngram', label: 'N-gram', disabled: false },
      { value: 'mtp', label: 'MTP - not supported by this model', disabled: true },
      { value: 'draft', label: 'Draft model', disabled: true },
      { value: 'dflash', label: 'DFlash', disabled: false }
    ])
  })

  it('picks a compatible draft model when switching to DFlash', () => {
    expect(speculativeChange(s, 'dflash')).toEqual({
      speculativeDecoding: 'dflash',
      draftModel: 'dflash.gguf'
    })
    expect(speculativeChange({ ...s, draftModel: 'dflash.gguf' }, 'dflash')).toEqual({
      speculativeDecoding: 'dflash'
    })
    expect(speculativeChange(s, 'ngram')).toEqual({ speculativeDecoding: 'ngram' })
    expect(draftModelOptions({ ...s, speculativeDecoding: 'dflash' })).toEqual(['dflash.gguf'])
    expect(draftModelOptions({ ...s, speculativeDecoding: 'ngram' })).toEqual([])
  })

  it('never sends a path as the draft model, and restarts the model for either', () => {
    expect(sanitizePatch({ draftModel: '../../etc/passwd' })).toEqual({})
    expect(sanitizePatch({ speculativeDecoding: 'mtp', draftModel: 'a.gguf' })).toEqual({
      speculativeDecoding: 'mtp',
      draftModel: 'a.gguf'
    })
    expect(patchReloads({ speculativeDecoding: 'ngram' })).toBe(true)
  })
})

describe('requestOptions: the Text tab on every chat request', () => {
  const s = {
    temperature: 0.6,
    topP: 0.9,
    topK: 40,
    minP: 0.05,
    repeatPenalty: 1.1,
    maxTokens: 1024,
    reasoningBudget: 512
  }

  it('sends the sampling values, Max output and the thinking budget', () => {
    expect(requestOptions(s, undefined)).toEqual({
      temperature: 0.6,
      top_p: 0.9,
      top_k: 40,
      min_p: 0.05,
      repeat_penalty: 1.1,
      max_tokens: 1024,
      reasoning_budget_tokens: 512
    })
  })

  it('sends no cap for Auto, and no budget when thinking is off or Auto', () => {
    const auto = requestOptions({ ...s, maxTokens: 0, reasoningBudget: 0 }, undefined)
    expect(auto).not.toHaveProperty('max_tokens')
    expect(auto).not.toHaveProperty('reasoning_budget_tokens')
    expect(requestOptions(s, false)).not.toHaveProperty('reasoning_budget_tokens')
    expect(requestOptions({}, true)).toEqual({})
  })
})

describe('agentOptions: an agent step is a short decision', () => {
  it('keeps the Text tab sampling but caps temperature low and never thinks', () => {
    const o = agentOptions({ temperature: 0.9, topP: 0.9, maxTokens: 0, reasoningBudget: 512 })
    expect(o.temperature).toBe(AGENT_TEMPERATURE)
    expect(o.top_p).toBe(0.9)
    expect(o).not.toHaveProperty('reasoning_budget_tokens')
  })

  it('keeps a lower temperature the user chose', () => {
    expect(agentOptions({ temperature: 0.1 }).temperature).toBe(0.1)
  })

  it('caps the reply even when Max output is Auto, or settings are unreadable', () => {
    expect(agentOptions({ maxTokens: 0 }).max_tokens).toBe(AGENT_MAX_TOKENS)
    expect(agentOptions(null)).toEqual({
      temperature: AGENT_TEMPERATURE,
      max_tokens: AGENT_MAX_TOKENS
    })
    expect(agentOptions({ maxTokens: 300 }).max_tokens).toBe(300)
  })
})
