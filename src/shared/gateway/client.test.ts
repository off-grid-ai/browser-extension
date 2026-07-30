import { describe, expect, it } from 'vitest'
import {
  attachImage,
  chatBody,
  GatewayClient,
  parseModels,
  type Transport,
  type TransportResponse
} from './client'
import { DONE_SENTINEL } from './sse'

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
      const spec = handler(url, init)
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

const contentFrame = (t: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`

async function collect(gen: AsyncGenerator<{ content: string }, unknown>) {
  const text: string[] = []
  let result = await gen.next()
  while (!result.done) {
    text.push(result.value.content)
    result = await gen.next()
  }
  return { text, ret: result.value }
}

describe('chatBody', () => {
  it('always requests a stream', () => {
    const body = JSON.parse(chatBody({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }))
    expect(body.stream).toBe(true)
  })

  it('omits temperature entirely when unset rather than sending undefined', () => {
    const body = JSON.parse(chatBody({ model: 'm', messages: [] }))
    expect('temperature' in body).toBe(false)
  })

  it('includes temperature when set, including 0', () => {
    const body = JSON.parse(chatBody({ model: 'm', messages: [], temperature: 0 }))
    expect(body.temperature).toBe(0)
  })

  it('sends plain string content when there is no image', () => {
    const body = JSON.parse(chatBody({ model: 'm', messages: [{ role: 'user', content: 'hi' }] }))
    expect(body.messages[0].content).toBe('hi')
  })
})

describe('attachImage', () => {
  const PNG = 'data:image/png;base64,AAAA'

  it('converts the last user message to content parts', () => {
    const out = attachImage([{ role: 'user', content: 'what is this' }], PNG)
    expect(out[0]?.content).toEqual([
      { type: 'text', text: 'what is this' },
      { type: 'image_url', image_url: { url: PNG } }
    ])
  })

  it('puts the text part BEFORE the image', () => {
    // Vision runtimes follow a leading instruction markedly better than a trailing one.
    const parts = attachImage([{ role: 'user', content: 'q' }], PNG)[0]?.content
    expect(Array.isArray(parts) && parts[0]?.type).toBe('text')
  })

  it('leaves earlier messages as plain strings', () => {
    const out = attachImage(
      [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'old' },
        { role: 'assistant', content: 'reply' },
        { role: 'user', content: 'new' }
      ],
      PNG
    )
    expect(out[0]?.content).toBe('sys')
    expect(out[1]?.content).toBe('old')
    expect(out[2]?.content).toBe('reply')
    expect(Array.isArray(out[3]?.content)).toBe(true)
  })

  it('targets the LAST user message, not the final message', () => {
    // A trailing assistant prefill is legitimate; the image still belongs to the question.
    const out = attachImage(
      [
        { role: 'user', content: 'question' },
        { role: 'assistant', content: 'prefill' }
      ],
      PNG
    )
    expect(Array.isArray(out[0]?.content)).toBe(true)
    expect(out[1]?.content).toBe('prefill')
  })

  it('is a no-op when there is no user message to attach to', () => {
    const out = attachImage([{ role: 'system', content: 'sys' }], PNG)
    expect(out).toEqual([{ role: 'system', content: 'sys' }])
  })

  it('does not mutate the message array it was given', () => {
    const original: Array<{ role: 'user'; content: string }> = [{ role: 'user', content: 'q' }]
    attachImage(original, PNG)
    expect(original[0]?.content).toBe('q')
  })

  it('flows through chatBody', () => {
    const body = JSON.parse(
      chatBody({ model: 'm', messages: [{ role: 'user', content: 'q' }], imageDataUrl: PNG })
    )
    expect(body.messages[0].content[1].image_url.url).toBe(PNG)
    expect(body.stream).toBe(true)
  })
})

describe('parseModels', () => {
  it('normalizes the OpenAI envelope', () => {
    const models = parseModels('{"data":[{"id":"qwen3","owned_by":"local"}]}')
    expect(models).toEqual([{ id: 'qwen3', ownedBy: 'local' }])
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

describe('GatewayClient.probe', () => {
  it('reports the model list when the gateway answers', async () => {
    const client = new GatewayClient(
      stubTransport(() => ({ ok: true, text: async () => '{"data":[{"id":"qwen3"}]}' }))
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

describe('GatewayClient.chat', () => {
  const req = { model: 'm', messages: [{ role: 'user' as const, content: 'hi' }] }

  it('streams deltas and returns null on a clean finish', async () => {
    const client = new GatewayClient(
      stubTransport(() => ({
        chunks: [contentFrame('Hello'), contentFrame(' world'), `data: ${DONE_SENTINEL}\n\n`]
      }))
    )
    const { text, ret } = await collect(client.chat(req))
    expect(text.join('')).toBe('Hello world')
    expect(ret).toBeNull()
  })

  it('reassembles a frame split across transport chunks', async () => {
    const whole = contentFrame('token')
    const client = new GatewayClient(
      stubTransport(() => ({
        chunks: [whole.slice(0, 12), whole.slice(12), `data: ${DONE_SENTINEL}\n\n`]
      }))
    )
    const { text } = await collect(client.chat(req))
    expect(text.join('')).toBe('token')
  })

  it('returns stream-interrupted when the body ends without a DONE sentinel', async () => {
    // The real-world case: desktop app quit mid-generation. The user must keep the
    // partial text AND learn why it stopped.
    const client = new GatewayClient(stubTransport(() => ({ chunks: [contentFrame('partial')] })))
    const { text, ret } = await collect(client.chat(req))
    expect(text.join('')).toBe('partial')
    expect((ret as { kind: string }).kind).toBe('stream-interrupted')
  })

  it('returns a classified error without yielding when the request is rejected', async () => {
    const client = new GatewayClient(
      stubTransport(() => ({ ok: false, status: 409, text: async () => 'no model' }))
    )
    const { text, ret } = await collect(client.chat(req))
    expect(text).toEqual([])
    expect((ret as { kind: string }).kind).toBe('no-model-active')
  })

  it('reports an abort as an abort, not as an error', async () => {
    const abort = Object.assign(new Error('stop'), { name: 'AbortError' })
    const client = new GatewayClient(stubTransport(() => ({ throws: abort })))
    const { ret } = await collect(client.chat(req))
    expect((ret as { kind: string }).kind).toBe('aborted')
  })

  it('posts to the chat completions path', async () => {
    let seen = { url: '', method: '' }
    const client = new GatewayClient(
      stubTransport((url, init) => {
        seen = { url, method: init.method }
        return { chunks: [`data: ${DONE_SENTINEL}\n\n`] }
      })
    )
    await collect(client.chat(req))
    expect(seen.url).toBe('http://127.0.0.1:7878/v1/chat/completions')
    expect(seen.method).toBe('POST')
  })
})
