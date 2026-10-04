import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTransport } from '../../background/transport'
import {
  audioFile,
  base64ToBytes,
  imageBody,
  isAudioDataUrl,
  MAX_SPEECH_CHARS,
  MediaClient,
  multipartBody,
  parseImage,
  parseSpeech,
  parseTranscription,
  speakableText,
  speechBody
} from './media'

const WEBM = `data:audio/webm;codecs=opus;base64,${btoa('fake-opus-bytes')}`
const WAV = `data:audio/wav;base64,${btoa('RIFFxxxx')}`

describe('isAudioDataUrl / audioFile', () => {
  it.each([WEBM, `data:audio/ogg;base64,${btoa('o')}`, `data:audio/mp4;base64,${btoa('m')}`, WAV])(
    'accepts %s',
    (url) => {
      expect(isAudioDataUrl(url)).toBe(true)
    }
  )

  it.each([
    'data:audio/flac;base64,AAAA',
    'data:image/png;base64,AAAA',
    'data:audio/webm;base64,not base64!',
    'https://example.com/a.webm'
  ])('rejects %s', (url) => {
    expect(isAudioDataUrl(url)).toBe(false)
  })

  it('names the part with an extension ffmpeg can sniff, and decodes the bytes', () => {
    const file = audioFile(WEBM)
    expect(file.name).toBe('recording.webm')
    expect(file.type).toBe('audio/webm')
    expect(new TextDecoder().decode(file.bytes)).toBe('fake-opus-bytes')
  })

  it('maps mp4 audio to .m4a', () => {
    expect(audioFile(`data:audio/mp4;base64,${btoa('m')}`).name).toBe('recording.m4a')
  })

  it('throws on anything else', () => {
    expect(() => audioFile('data:audio/flac;base64,AAAA')).toThrow()
  })
})

describe('multipartBody', () => {
  it('frames one file part with the boundary', () => {
    const { contentType, body } = multipartBody(
      { name: 'a.webm', type: 'audio/webm', bytes: base64ToBytes(btoa('XYZ')) },
      'B'
    )
    expect(contentType).toBe('multipart/form-data; boundary=B')
    const text = new TextDecoder().decode(body)
    expect(text).toBe(
      '--B\r\nContent-Disposition: form-data; name="file"; filename="a.webm"\r\nContent-Type: audio/webm\r\n\r\nXYZ\r\n--B--\r\n'
    )
  })
})

describe('response parsing (gateway contract guards)', () => {
  it('reads { text } from a transcription', () => {
    expect(parseTranscription('{"text":"  hello there "}')).toBe('hello there')
  })

  it('rejects a transcription without text', () => {
    expect(() => parseTranscription('{}')).toThrow()
  })

  it('reads { audio: dataUrl } from speech with response_format json', () => {
    expect(parseSpeech(JSON.stringify({ audio: WAV, format: 'wav' }))).toBe(WAV)
  })

  it.each([{}, { audio: 'https://x/a.wav' }, { audio: 'data:text/html;base64,AAAA' }])(
    'rejects speech %j',
    (body) => {
      expect(() => parseSpeech(JSON.stringify(body))).toThrow()
    }
  )

  it('reads data[0].b64_json from an image generation', () => {
    expect(parseImage('{"data":[{"b64_json":"iVBORw0K"}]}')).toBe('data:image/png;base64,iVBORw0K')
  })

  it.each([
    {},
    { data: [] },
    { data: [{ url: 'file:///x.png' }] },
    { data: [{ b64_json: '<svg>' }] }
  ])('rejects image %j', (body) => {
    expect(() => parseImage(JSON.stringify(body))).toThrow()
  })

  it('asks for JSON speech and b64 images, never file:// urls', () => {
    expect(JSON.parse(speechBody('hi'))).toEqual({ input: 'hi', response_format: 'json' })
    expect(JSON.parse(speechBody('hi', 'af_heart')).voice).toBe('af_heart')
    expect(JSON.parse(imageBody('a fox'))).toEqual({ prompt: 'a fox', response_format: 'b64_json' })
  })
})

describe('speakableText', () => {
  it('strips markdown syntax a voice would read aloud', () => {
    const md =
      '# Title\n\n**Bold** and _em_ with `code` and [a link](https://x).\n\n- one\n- two\n1. three'
    expect(speakableText(md)).toBe('Title Bold and em with code and a link. one two three')
  })

  it('drops code blocks and images entirely', () => {
    expect(speakableText('Before\n```js\nconst x = 1\n```\n![alt](p.png) after')).toBe(
      'Before after'
    )
  })

  it('caps very long answers', () => {
    expect(speakableText('word '.repeat(5000))).toHaveLength(MAX_SPEECH_CHARS)
  })
})

// Integration: the REAL fetch transport against a local server, so the multipart bytes and
// headers are what an actual HTTP parser sees, not what a stub assumes.
describe('MediaClient over real HTTP', () => {
  let server: Server | null = null

  afterEach(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()))
    server = null
  })

  async function serve(
    handler: (req: IncomingMessage, body: Buffer) => { status: number; body: string }
  ): Promise<MediaClient> {
    server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c))
      req.on('end', () => {
        const out = handler(req, Buffer.concat(chunks))
        res.writeHead(out.status, { 'content-type': 'application/json' })
        res.end(out.body)
      })
    })
    await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()))
    const { port } = server.address() as AddressInfo
    return new MediaClient(fetchTransport, `http://127.0.0.1:${port}/v1`)
  }

  it('transcribes: posts a multipart file the server can parse', async () => {
    let seen = { url: '', type: '', body: '' }
    const client = await serve((req, body) => {
      seen = { url: req.url ?? '', type: req.headers['content-type'] ?? '', body: body.toString() }
      return { status: 200, body: '{"text":"hello"}' }
    })
    const result = await client.transcribe(WEBM)
    expect(result).toEqual({ ok: true, value: 'hello' })
    expect(seen.url).toBe('/v1/audio/transcriptions')
    expect(seen.type).toMatch(/^multipart\/form-data; boundary=/)
    expect(seen.body).toContain('filename="recording.webm"')
    expect(seen.body).toContain('fake-opus-bytes')
  })

  it('refuses a malformed recording without a request', async () => {
    let called = false
    const client = await serve(() => {
      called = true
      return { status: 200, body: '{}' }
    })
    const result = await client.transcribe('data:audio/flac;base64,AAAA')
    expect(result.ok).toBe(false)
    expect(called).toBe(false)
  })

  it('speaks: returns the audio data URL', async () => {
    const client = await serve((req, body) => {
      expect(req.url).toBe('/v1/audio/speech')
      expect(JSON.parse(body.toString()).input).toBe('hi')
      return { status: 200, body: JSON.stringify({ audio: WAV }) }
    })
    expect(await client.speak('hi')).toEqual({ ok: true, value: WAV })
  })

  it('generates an image', async () => {
    const client = await serve(() => ({ status: 200, body: '{"data":[{"b64_json":"QUJD"}]}' }))
    expect(await client.generateImage('a fox')).toEqual({
      ok: true,
      value: 'data:image/png;base64,QUJD'
    })
  })

  it('explains a 501 as no image model installed', async () => {
    const client = await serve(() => ({ status: 501, body: '{"error":"unavailable"}' }))
    const result = await client.generateImage('a fox')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error.message).toMatch(/No image model is installed/)
  })

  it('classifies other failures through the shared classifier', async () => {
    const client = await serve(() => ({ status: 409, body: '{"error":"no active model"}' }))
    const result = await client.speak('hi')
    expect(!result.ok && result.error.kind).toBe('no-model-active')
  })

  it('treats a malformed success body as a failure, not a crash', async () => {
    const client = await serve(() => ({ status: 200, body: 'not json' }))
    expect((await client.speak('hi')).ok).toBe(false)
  })

  it('reports the gateway unreachable when nothing listens', async () => {
    const client = new MediaClient(fetchTransport, 'http://127.0.0.1:1/v1')
    const result = await client.speak('hi')
    expect(!result.ok && result.error.kind).toBe('gateway-unreachable')
  })
})
