import { describe, expect, it } from 'vitest'
import {
  probeBody,
  readProbe,
  cachedSupport,
  NO_TOOLS_TTL_MS,
  rememberedSupport,
  type SupportStoreDeps
} from './probe'

const reply = (message: unknown) => JSON.stringify({ choices: [{ message }] })

describe('probeBody', () => {
  it('forces one tiny tool call', () => {
    const body = JSON.parse(probeBody('qwen'))
    expect(body).toMatchObject({
      model: 'qwen',
      tool_choice: 'required',
      max_tokens: 32,
      stream: false
    })
    expect(body.tools[0].function.name).toBe('ping')
  })
})

describe('readProbe', () => {
  it('is yes when the model calls the tool natively', () => {
    const body = reply({
      content: null,
      tool_calls: [{ id: 'a', function: { name: 'ping', arguments: '{}' } }]
    })
    expect(readProbe(200, body)).toBe('yes')
  })

  it('is yes for a JSON tool call written as text', () => {
    expect(readProbe(200, reply({ content: '{"tool":"ping","args":{}}' }))).toBe('yes')
  })

  it('is no when the model answers in prose', () => {
    expect(readProbe(200, reply({ content: 'Pong!' }))).toBe('no')
  })

  it.each([
    [500, '{"error":{"message":"tools param requires --jinja flag"}}'],
    [400, '{"error":"chat template does not support tool calls"}']
  ])('is no when the runtime refuses tools (%d)', (status, body) => {
    expect(readProbe(status, body)).toBe('no')
  })

  it.each([
    [409, '{"error":"no active model"}'],
    [503, 'loading'],
    [200, 'not json'],
    [200, '{"choices":[]}']
  ])('is unknown for failures that say nothing about tools (%d %s)', (status, body) => {
    expect(readProbe(status, body)).toBe('unknown')
  })
})

describe('probe thinking', () => {
  it('turns thinking off so a reasoning model answers with the tool call', () => {
    expect(JSON.parse(probeBody('qwen')).chat_template_kwargs).toEqual({ enable_thinking: false })
  })
})

describe('cachedSupport', () => {
  const now = 1_000_000_000
  it('keeps a yes', () => {
    expect(cachedSupport({ answer: 'yes', at: 0 }, now)).toBe('yes')
    expect(cachedSupport('yes', now)).toBe('yes')
  })

  it('keeps a no for a day, then asks again', () => {
    expect(cachedSupport({ answer: 'no', at: now - 1000 }, now)).toBe('no')
    expect(cachedSupport({ answer: 'no', at: now - NO_TOOLS_TTL_MS }, now)).toBeNull()
  })

  it('asks again for a no stored without a time, or anything else', () => {
    // Before, a single "no" hid Agent mode for that model for good.
    for (const entry of ['no', undefined, null, 3, { answer: 'maybe', at: now }]) {
      expect(cachedSupport(entry, now)).toBeNull()
    }
  })
})

describe('rememberedSupport', () => {
  function store(answers: Record<string, 'yes' | 'no'>) {
    let saved: Record<string, unknown> | undefined
    let desktop = 'http://192.0.2.10:7878/v1'
    const probes: string[] = []
    const deps: SupportStoreDeps = {
      read: async () => saved,
      write: async (a) => void (saved = a),
      probe: async (model) => {
        probes.push(`${desktop} ${model}`)
        return answers[desktop] ?? 'unknown'
      },
      desktop: async () => desktop,
      now: () => 0
    }
    return { deps, probes, switchTo: (address: string) => (desktop = address) }
  }

  it('asks once per model on one desktop', async () => {
    const s = store({ 'http://192.0.2.10:7878/v1': 'yes' })
    const support = rememberedSupport(s.deps)
    expect(await support('synthetic-model')).toBe('yes')
    expect(await support('synthetic-model')).toBe('yes')
    expect(s.probes).toHaveLength(1)
  })

  it('asks again for the same model name on another desktop', async () => {
    const s = store({ 'http://192.0.2.10:7878/v1': 'yes', 'http://192.0.2.20:7878/v1': 'no' })
    const support = rememberedSupport(s.deps)
    expect(await support('synthetic-model')).toBe('yes')
    s.switchTo('http://192.0.2.20:7878/v1')
    expect(await support('synthetic-model')).toBe('no')
    s.switchTo('http://192.0.2.10:7878/v1')
    expect(await support('synthetic-model')).toBe('yes')
    expect(s.probes).toHaveLength(2)
  })
})
