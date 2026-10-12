import { describe, expect, it } from 'vitest'
import {
  advertisesVision,
  isChatCapable,
  mayAcceptImages,
  modelLabel,
  GatewayClient,
  parseModels,
  type Transport,
  type TransportResponse
} from './client'

// A second Transport implementation. Its existence is the architectural test: if a caller
// ever starts branching on the concrete fetch transport instead of the interface, these
// stop compiling. See CLAUDE.md "Tests guard the architecture too".
function stubTransport(
  handler: (
    url: string,
    init: { method: string; body?: string }
  ) => Partial<TransportResponse> & {
    chunks?: string[]
    throws?: unknown
  }
): Transport {
  return {
    async request(url, init) {
      // The chat client only ever sends string bodies; bytes belong to the media client.
      const spec = handler(url, {
        method: init.method,
        ...(typeof init.body === 'string' ? { body: init.body } : {})
      })
      if (spec.throws) {
        throw spec.throws
      }
      const chunks = spec.chunks ?? []
      return {
        ok: spec.ok ?? true,
        status: spec.status ?? 200,
        text: async () => (await spec.text?.()) ?? '',
        async *stream() {
          for (const c of chunks) {
            yield c
          }
        }
      }
    }
  }
}

describe('parseModels', () => {
  it('normalizes the OpenAI envelope', () => {
    const models = parseModels('{"data":[{"id":"qwen3","owned_by":"local","kind":"chat"}]}')
    expect(models).toEqual([{ id: 'qwen3', ownedBy: 'local', kind: 'chat' }])
  })

  it('captures the vision kind the gateway advertises', () => {
    // Dropping `kind` was a real defect: the UI offered screenshot attachment on text-only
    // models and the request failed at the runtime instead of being prevented.
    const models = parseModels('{"data":[{"id":"gemma-vl","kind":"vision"}]}')
    expect(models[0]?.kind).toBe('vision')
  })

  it.each(['chat', 'vision', 'image', 'speech', 'transcription'])('recognizes kind %s', (kind) => {
    expect(parseModels(`{"data":[{"id":"m","kind":"${kind}"}]}`)[0]?.kind).toBe(kind)
  })

  it('marks a missing kind unknown rather than assuming chat', () => {
    expect(parseModels('{"data":[{"id":"m"}]}')[0]?.kind).toBe('unknown')
  })

  it('marks an unrecognized kind unknown, not chat', () => {
    // A gateway newer than this extension. Calling it chat would put, say, a future
    // 'rerank' engine into the chat picker.
    expect(parseModels('{"data":[{"id":"m","kind":"rerank"}]}')[0]?.kind).toBe('unknown')
  })

  it('defaults a missing owner rather than emitting undefined', () => {
    expect(parseModels('{"data":[{"id":"a"}]}')[0]?.ownedBy).toBe('local')
  })

  it('drops entries with no usable id instead of producing broken picker rows', () => {
    expect(parseModels('{"data":[{"id":"ok"},{"owned_by":"local"}]}')).toHaveLength(1)
  })

  it('tolerates an empty or absent data array', () => {
    expect(parseModels('{}')).toEqual([])
    expect(parseModels('{"data":[]}')).toEqual([])
  })
})

describe('advertisesVision', () => {
  const model = (kind: string) => ({ id: 'm', ownedBy: 'local', kind }) as never

  it('is true only when the gateway says vision', () => {
    expect(advertisesVision(model('vision'))).toBe(true)
  })

  it.each(['chat', 'image', 'speech', 'transcription', 'unknown'])('is false for %s', (kind) => {
    expect(advertisesVision(model(kind))).toBe(false)
  })

  it('is false for no model at all', () => {
    expect(advertisesVision(undefined)).toBe(false)
  })

  it('does NOT treat an image-generation model as vision', () => {
    // The naming trap: kind 'image' means text-to-image OUTPUT, not vision INPUT.
    expect(advertisesVision(model('image'))).toBe(false)
  })
})

describe('mayAcceptImages', () => {
  const model = (kind: string) => ({ id: 'm', ownedBy: 'local', kind }) as never

  // Deliberately permissive. The gateway under-reports vision: tagLlmEntry derives `kind`
  // from a `capabilities` array llama-server does not send, so gemma-4-E4B with its mmproj
  // present on disk is reported as plain 'chat'. A strict kind === 'vision' gate therefore
  // HID screenshots from a user whose setup supported them, which is the reported bug.
  it('allows a chat model, because the gateway may simply not have said', () => {
    expect(mayAcceptImages(model('chat'))).toBe(true)
  })

  it('allows an advertised vision model', () => {
    expect(mayAcceptImages(model('vision'))).toBe(true)
  })

  it('allows an unknown kind', () => {
    expect(mayAcceptImages(model('unknown'))).toBe(true)
  })

  it.each(['image', 'speech', 'transcription'])('still refuses %s, which cannot chat', (kind) => {
    expect(mayAcceptImages(model(kind))).toBe(false)
  })

  it('is false for no model at all', () => {
    expect(mayAcceptImages(undefined)).toBe(false)
  })
})

describe('modelLabel', () => {
  it('strips a full weights path down to the filename', () => {
    // llama-server reports the id as an absolute path, which is unreadable in a 400px picker.
    expect(
      modelLabel(
        '/Users/apple/Library/Application Support/Off Grid AI Desktop/models/gemma-4-E4B-it-Q4_K_M.gguf'
      )
    ).toBe('gemma-4-E4B-it-Q4_K_M')
  })

  it('strips a Windows path', () => {
    expect(modelLabel('C:\\Users\\me\\models\\qwen3-4B-Q4.gguf')).toBe('qwen3-4B-Q4')
  })

  it('leaves a catalog id alone, since that is the name users recognize', () => {
    expect(modelLabel('unsloth/gemma-4-E4B-it-GGUF')).toBe('unsloth/gemma-4-E4B-it-GGUF')
  })

  it('drops a bare .gguf suffix', () => {
    expect(modelLabel('kokoro.gguf')).toBe('kokoro')
  })

  it('leaves a plain id alone', () => {
    expect(modelLabel('kokoro')).toBe('kokoro')
  })

  it('handles an empty id without throwing', () => {
    expect(modelLabel('')).toBe('')
  })
})

describe('isChatCapable', () => {
  const model = (kind: string) => ({ id: 'm', ownedBy: 'local', kind }) as never

  it.each(['chat', 'vision'])('accepts %s', (kind) => {
    expect(isChatCapable(model(kind))).toBe(true)
  })

  it.each(['image', 'speech', 'transcription'])('rejects %s', (kind) => {
    expect(isChatCapable(model(kind))).toBe(false)
  })

  it('allows an unknown kind through rather than hiding a usable model', () => {
    // Erring the other way here would make the picker empty against a newer gateway.
    expect(isChatCapable(model('unknown'))).toBe(true)
  })
})

describe('GatewayClient.probe', () => {
  it('reports the model list when the gateway answers', async () => {
    const client = new GatewayClient(
      stubTransport(() => ({
        ok: true,
        text: async () => '{"data":[{"id":"qwen3","kind":"chat"}]}'
      }))
    )
    const result = await client.probe()
    expect(result.reachable).toBe(true)
    expect(result.reachable && result.models.map((m) => m.id)).toEqual(['qwen3'])
  })

  it('classifies a dead port as the desktop app not running', async () => {
    const client = new GatewayClient(
      stubTransport(() => ({ throws: new TypeError('fetch failed') }))
    )
    const result = await client.probe()
    expect(result.reachable).toBe(false)
    expect(!result.reachable && result.error.kind).toBe('gateway-unreachable')
  })

  it('classifies a foreign 404 as something else on the port', async () => {
    const client = new GatewayClient(
      stubTransport(() => ({ ok: false, status: 404, text: async () => 'Not Found' }))
    )
    const result = await client.probe()
    expect(!result.reachable && result.error.kind).toBe('not-the-gateway')
  })

  it('targets the configured base URL, not a hardcoded one', async () => {
    let seen = ''
    const client = new GatewayClient(
      stubTransport((url) => {
        seen = url
        return { ok: true, text: async () => '{"data":[]}' }
      }),
      'http://127.0.0.1:9999/v1'
    )
    await client.probe()
    expect(seen).toBe('http://127.0.0.1:9999/v1/models')
  })
})
