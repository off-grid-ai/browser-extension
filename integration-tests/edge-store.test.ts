import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error — .mjs release script, intentionally untyped and shared with node scripts
import {
  createEdgeStoreClient,
  missingEdgeStoreSettings,
  readEdgeStoreSettings,
  releaseToEdgeStore
} from '../scripts/edge-store.mjs'

// The Edge Add-ons client runs for real against a local stub that speaks the v1.1 API shapes.

interface Seen {
  method: string
  path: string
  auth: string | undefined
  client: string | undefined
  body: string
}

let server: Server | null = null

afterEach(async () => {
  await new Promise((done) => (server ? server.close(done) : done(undefined)))
  server = null
})

async function store(answers: {
  upload?: object[]
  submit?: object[]
}): Promise<{ base: string; seen: Seen[] }> {
  const seen: Seen[] = []
  const uploads = [...(answers.upload ?? [{ status: 'Succeeded' }])]
  const submits = [...(answers.submit ?? [{ status: 'Succeeded' }])]
  server = createServer((req: IncomingMessage, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      const path = req.url ?? ''
      seen.push({
        method: req.method ?? '',
        path,
        auth: req.headers.authorization,
        client: req.headers['x-clientid'] as string,
        body
      })
      if (req.method === 'POST' && path.endsWith('/submissions/draft/package')) {
        res.writeHead(202, { Location: `${path}/operations/op-up` }).end()
      } else if (req.method === 'POST' && path.endsWith('/submissions')) {
        res.writeHead(202, { Location: `${path}/operations/op-sub` }).end()
      } else if (path.endsWith('/operations/op-up')) {
        res
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(uploads.length > 1 ? uploads.shift() : uploads[0]))
      } else if (path.endsWith('/operations/op-sub')) {
        res
          .writeHead(200, { 'Content-Type': 'application/json' })
          .end(JSON.stringify(submits.length > 1 ? submits.shift() : submits[0]))
      } else {
        res.writeHead(404).end()
      }
    })
  })
  await new Promise((done) => server!.listen(0, '127.0.0.1', () => done(undefined)))
  return { base: `http://127.0.0.1:${(server!.address() as AddressInfo).port}`, seen }
}

const settings = readEdgeStoreSettings({
  EDGE_PRODUCT_ID: ' prod-1 ',
  EDGE_CLIENT_ID: 'client-1',
  EDGE_API_KEY: 'key-1'
})
const quick = { attempts: 3, delayMs: 1 }

describe('Edge Add-ons client', () => {
  it('lists every missing setting', () => {
    expect(missingEdgeStoreSettings({ EDGE_CLIENT_ID: ' ' })).toEqual([
      'EDGE_PRODUCT_ID',
      'EDGE_CLIENT_ID',
      'EDGE_API_KEY'
    ])
  })

  it('uploads the package, waits for it, then submits it with notes', async () => {
    const { base, seen } = await store({
      upload: [{ status: 'InProgress' }, { status: 'Succeeded' }]
    })
    const client = createEdgeStoreClient({ settings, apiBase: base })
    const result = await releaseToEdgeStore(client, {
      zip: Buffer.from('zip'),
      mode: 'publish',
      notes: 'Version 1.2.3',
      poll: quick
    })
    expect(result).toEqual({ submitted: true, skipped: null })
    expect(seen.map((s) => `${s.method} ${s.path}`)).toEqual([
      'POST /v1/products/prod-1/submissions/draft/package',
      'GET /v1/products/prod-1/submissions/draft/package/operations/op-up',
      'GET /v1/products/prod-1/submissions/draft/package/operations/op-up',
      'POST /v1/products/prod-1/submissions',
      'GET /v1/products/prod-1/submissions/operations/op-sub'
    ])
    expect(seen[0]).toMatchObject({ auth: 'ApiKey key-1', client: 'client-1', body: 'zip' })
    expect(JSON.parse(seen[3]!.body)).toEqual({ notes: 'Version 1.2.3' })
  })

  it('upload mode stops at the draft', async () => {
    const { base, seen } = await store({})
    const result = await releaseToEdgeStore(createEdgeStoreClient({ settings, apiBase: base }), {
      zip: Buffer.from('z'),
      mode: 'upload',
      poll: quick
    })
    expect(result).toEqual({ submitted: false, skipped: null })
    expect(seen.some((s) => s.path.endsWith('/submissions'))).toBe(false)
  })

  it('a failed upload says why', async () => {
    const { base } = await store({
      upload: [
        {
          status: 'Failed',
          message: 'Bad package.',
          errors: [{ message: 'manifest.json missing' }]
        }
      ]
    })
    await expect(
      releaseToEdgeStore(createEdgeStoreClient({ settings, apiBase: base }), {
        zip: Buffer.from('z'),
        mode: 'publish',
        poll: quick
      })
    ).rejects.toThrow('Upload did not succeed: Bad package. manifest.json missing')
  })

  it('leaves the draft in place while another submission is being certified', async () => {
    const { base } = await store({
      submit: [
        {
          status: 'Failed',
          errorCode: 'InProgressSubmission',
          message: 'A submission is in progress.'
        }
      ]
    })
    const result = await releaseToEdgeStore(createEdgeStoreClient({ settings, apiBase: base }), {
      zip: Buffer.from('z'),
      mode: 'publish',
      poll: quick
    })
    expect(result).toEqual({ submitted: false, skipped: 'A submission is in progress.' })
  })
})
