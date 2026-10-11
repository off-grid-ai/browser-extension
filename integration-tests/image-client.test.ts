import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTransport } from '../src/shared/gateway/fetch-transport'
import { generateImage, parseImage, imageBody } from '../e2e/fixtures/image-client'

describe('Desktop fixture image generation', () => {
  let server: Server | null = null

  afterEach(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()))
    server = null
  })

  async function serve(
    handler: (req: IncomingMessage, body: Buffer) => { status: number; body: string }
  ): Promise<string> {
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
    return `http://127.0.0.1:${port}/v1`
  }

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

  it('generates an image', async () => {
    const url = await serve(() => ({ status: 200, body: '{"data":[{"b64_json":"QUJD"}]}' }))
    expect(await generateImage(fetchTransport, url, 'a fox')).toEqual({
      ok: true,
      value: 'data:image/png;base64,QUJD'
    })
  })

  it('explains a 501 as no image model installed', async () => {
    const url = await serve(() => ({ status: 501, body: '{"error":"unavailable"}' }))
    const result = await generateImage(fetchTransport, url, 'a fox')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error.message).toMatch(/No image model is installed/)
  })

  it('requests base64 JSON', () => {
    expect(JSON.parse(imageBody('a fox'))).toEqual({ prompt: 'a fox', response_format: 'b64_json' })
  })
})
