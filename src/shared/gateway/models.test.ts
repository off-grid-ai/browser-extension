import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTransport } from '../../background/transport'
import {
  formatBytes,
  KIND_LABEL,
  MODEL_TABS,
  modelCards,
  ModelsClient,
  parseActive,
  parseCatalog,
  parseInstalled,
  parseProgress,
  parseSuccess,
  progressLine,
  textModelChoices,
  type ActiveModels,
  type CatalogEntry
} from './models'

// Shapes copied from desktop models-manager.ts / catalog-logic.ts. These are the gateway
// contract guards: if the desktop renames a field, these go red before users notice.
const CATALOG = {
  kinds: ['text', 'image', 'voice', 'transcription', 'computer_use'],
  models: [
    {
      id: 'gemma-4-e4b',
      name: 'Gemma 4 E4B',
      kind: 'text',
      org: 'Google',
      params: 4,
      minRamGb: 8,
      tags: ['Fast', 'Vision'],
      files: [
        { name: 'model.gguf', sizeBytes: 3_000_000_000 },
        { name: 'mmproj.gguf', sizeBytes: 500_000_000, role: 'mmproj' }
      ]
    },
    { id: 'qwen-coder', name: 'Qwen Coder', kind: 'text', tags: ['Coding'], files: [] },
    {
      id: 'soon',
      name: 'Soon',
      kind: 'text',
      availability: 'coming_soon',
      availabilityNote: 'Later'
    },
    { id: 'sdxl', name: 'SDXL Turbo', kind: 'image', files: [{ name: 'x', sizeBytes: 7e9 }] },
    { id: 'kokoro', name: 'Kokoro', kind: 'voice' },
    { id: 'weird', kind: 'hologram' },
    { name: 'no id' },
    null
  ]
}

const NONE: ActiveModels = {
  text: null,
  image: null,
  computer_use: null,
  voice: null,
  transcription: null
}

describe('parseCatalog', () => {
  const entries = parseCatalog(JSON.stringify(CATALOG))

  it('keeps every entry with an id and drops the rest', () => {
    expect(entries.map((e) => e.id)).toEqual([
      'gemma-4-e4b',
      'qwen-coder',
      'soon',
      'sdxl',
      'kokoro',
      'weird'
    ])
  })

  it('sums file sizes and formats params', () => {
    expect(entries[0]).toMatchObject({
      sizeBytes: 3_500_000_000,
      params: '4B',
      org: 'Google',
      minRamGb: 8
    })
  })

  it('flags coming-soon entries and keeps their note', () => {
    expect(entries[2]).toMatchObject({ comingSoon: true, note: 'Later' })
  })

  it('maps an unknown kind to other and falls back to the id for a name', () => {
    expect(entries[5]).toMatchObject({ kind: 'other', name: 'weird' })
  })

  it('tolerates a missing models array', () => {
    expect(parseCatalog('{}')).toEqual([])
  })

  it('accepts a string params value as-is', () => {
    expect(parseCatalog('{"models":[{"id":"a","params":"7x8B"}]}')[0]?.params).toBe('7x8B')
  })
})

describe('parseInstalled / parseActive', () => {
  it('reads installed ids', () => {
    expect(parseInstalled('{"installed":["a",3,"b"]}')).toEqual(['a', 'b'])
    expect(parseInstalled('{}')).toEqual([])
  })

  it('maps the gateway speech slot onto the voice tab', () => {
    const active = parseActive('{"text":"gemma","speech":"kokoro","image":null,"transcription":""}')
    expect(active).toEqual({
      text: 'gemma',
      voice: 'kokoro',
      image: null,
      computer_use: null,
      transcription: null
    })
  })

  it('labels every tab', () => {
    for (const kind of MODEL_TABS) {
      expect(KIND_LABEL[kind]).toBeTruthy()
    }
  })
})

describe('parseProgress', () => {
  it('reads a live download', () => {
    const p = parseProgress(
      JSON.stringify({
        status: 'downloading',
        percent: 41.6,
        downloadedBytes: 1e9,
        totalBytes: 4e9,
        bytesPerSecond: 2e7
      })
    )
    expect(p).toEqual({
      status: 'downloading',
      percent: 42,
      downloadedBytes: 1e9,
      totalBytes: 4e9,
      bytesPerSecond: 2e7
    })
  })

  it('treats an unknown status as idle and clamps percent', () => {
    expect(parseProgress('{"status":"exploding","percent":140}')).toEqual({
      status: 'idle',
      percent: 100
    })
  })

  it('keeps a failure reason', () => {
    expect(parseProgress('{"status":"failed","error":"disk full"}').error).toBe('disk full')
  })
})

describe('parseSuccess', () => {
  it('accepts success', () => {
    expect(parseSuccess('{"success":true}')).toBe(true)
  })

  it('throws the gateway reason on refusal', () => {
    expect(() => parseSuccess('{"success":false,"error":"model is active"}')).toThrow(
      'model is active'
    )
    expect(() => parseSuccess('{}')).toThrow('refused')
  })
})

describe('modelCards', () => {
  const catalog = parseCatalog(JSON.stringify(CATALOG))

  it('sorts Active, Installed, Available, Coming soon, keeping catalog order within each', () => {
    const cards = modelCards(
      {
        catalog,
        installed: ['qwen-coder', 'gemma-4-e4b'],
        active: { ...NONE, text: 'qwen-coder' }
      },
      'text'
    )
    expect(cards.map((c) => [c.id, c.state])).toEqual([
      ['qwen-coder', 'active'],
      ['gemma-4-e4b', 'installed'],
      ['soon', 'coming-soon']
    ])
  })

  it('shows only the tab kind', () => {
    expect(modelCards({ catalog, installed: [], active: NONE }, 'image').map((c) => c.id)).toEqual([
      'sdxl'
    ])
  })

  it('filters by name, org and tag', () => {
    const input = { catalog, installed: [], active: NONE }
    expect(modelCards(input, 'text', 'google').map((c) => c.id)).toEqual(['gemma-4-e4b'])
    expect(modelCards(input, 'text', 'coding').map((c) => c.id)).toEqual(['qwen-coder'])
    expect(modelCards(input, 'text', 'zzz')).toEqual([])
  })

  it('marks the active voice model through the speech mapping', () => {
    const active = parseActive('{"speech":"kokoro"}')
    expect(modelCards({ catalog, installed: ['kokoro'], active }, 'voice')[0]?.state).toBe('active')
  })

  it('lists an available model', () => {
    const only: CatalogEntry[] = catalog.filter((c) => c.id === 'sdxl')
    expect(modelCards({ catalog: only, installed: [], active: NONE }, 'image')[0]?.state).toBe(
      'available'
    )
  })
})

describe('textModelChoices', () => {
  const inventory = {
    catalog: parseCatalog(
      JSON.stringify({
        models: [
          { id: 'qwen', name: 'Qwen 3.5 9B', kind: 'text', tags: ['Vision'] },
          { id: 'smol', name: 'SmolLM2', kind: 'text' },
          { id: 'big', name: 'Not installed', kind: 'text' },
          { id: 'gemini', name: 'Gemini Flash', kind: 'text', remoteServerId: 'openrouter' },
          { id: 'cuda', name: 'Linux CUDA', kind: 'text', remoteServerId: 'linux-box' },
          {
            id: 'soon',
            name: 'Soon',
            kind: 'text',
            remoteServerId: 'x',
            availability: 'coming_soon'
          },
          { id: 'sdxl', name: 'Image', kind: 'image' }
        ]
      })
    ),
    installed: ['qwen', 'smol'],
    active: { ...NONE, text: 'smol' }
  }

  it('lists installed and remote text models, active first, and nothing else', () => {
    const choices = textModelChoices(inventory)
    expect(choices.current?.id).toBe('smol')
    expect(choices.onDevice.map((c) => c.id)).toEqual(['smol', 'qwen'])
    expect(choices.remote.map((c) => c.id)).toEqual(['gemini', 'cuda'])
  })

  it('reads remote and vision from the catalog', () => {
    const [qwen, , , gemini] = inventory.catalog
    expect(qwen).toMatchObject({ remote: false, vision: true })
    expect(gemini).toMatchObject({ remote: true, vision: false })
  })

  it('has no current model when none is active', () => {
    expect(textModelChoices({ ...inventory, active: NONE }).current).toBeNull()
  })
})

describe('formatBytes / progressLine', () => {
  it.each([
    [0, '-'],
    [640e6, '640 MB'],
    [1, '1 MB'],
    [3.5e9, '3.5 GB']
  ])('%d -> %s', (n, s) => {
    expect(formatBytes(n)).toBe(s)
  })

  it('describes a download', () => {
    expect(
      progressLine({
        status: 'downloading',
        percent: 25,
        downloadedBytes: 1e9,
        totalBytes: 4e9,
        bytesPerSecond: 2e7
      })
    ).toBe('1.0 GB of 4.0 GB · 20 MB/s')
    expect(progressLine({ status: 'queued', percent: 0 })).toBe('Queued')
    expect(progressLine({ status: 'downloading', percent: 7 })).toBe('7%')
  })
})

describe('ModelsClient over real HTTP', () => {
  let server: Server | null = null
  const seen: { method: string; url: string; body: string }[] = []

  afterEach(async () => {
    seen.length = 0
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()))
    server = null
  })

  async function serve(routes: Record<string, { status?: number; body: unknown }>) {
    server = createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => (body += c.toString()))
      req.on('end', () => {
        seen.push({ method: req.method ?? '', url: req.url ?? '', body })
        const route = routes[`${req.method} ${req.url}`]
        res.writeHead(route?.status ?? (route ? 200 : 404), { 'content-type': 'application/json' })
        res.end(JSON.stringify(route?.body ?? { error: 'not found' }))
      })
    })
    await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()))
    return new ModelsClient(
      fetchTransport,
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
    )
  }

  it('loads the inventory from three routes', async () => {
    const client = await serve({
      'GET /v1/models/catalog': { body: CATALOG },
      'GET /v1/models/installed': { body: { installed: ['kokoro'] } },
      'GET /v1/models/active': { body: { speech: 'kokoro' } }
    })
    const result = await client.inventory()
    expect(result.ok && result.value.installed).toEqual(['kokoro'])
    expect(result.ok && result.value.active.voice).toBe('kokoro')
  })

  it.each(['catalog', 'installed', 'active'])(
    'fails the inventory when %s fails',
    async (broken) => {
      const routes: Record<string, { status?: number; body: unknown }> = {
        'GET /v1/models/catalog': { body: CATALOG },
        'GET /v1/models/installed': { body: { installed: [] } },
        'GET /v1/models/active': { body: {} }
      }
      routes[`GET /v1/models/${broken}`] = { status: 500, body: { error: `${broken} broke` } }
      const result = await (await serve(routes)).inventory()
      expect(!result.ok && result.error.message).toBe(`${broken} broke`)
    }
  )

  it('pulls, polls, cancels, activates and deletes with the desktop body shapes', async () => {
    const client = await serve({
      'POST /v1/models/pull': { status: 202, body: { status: 'started' } },
      'GET /v1/models/pull/status?id=org%2Fmodel': { body: { status: 'downloading', percent: 5 } },
      'POST /v1/models/cancel': { body: { cancelled: true } },
      'POST /v1/models/activate': { body: { success: true } },
      'POST /v1/models/delete': { body: { success: true, freedFiles: 2 } }
    })
    expect((await client.pull('org/model')).ok).toBe(true)
    const progress = await client.progress('org/model')
    expect(progress.ok && progress.value.percent).toBe(5)
    expect((await client.cancel('org/model')).ok).toBe(true)
    expect((await client.activate('kokoro', 'voice')).ok).toBe(true)
    expect((await client.remove('kokoro')).ok).toBe(true)
    expect(seen.map((s) => [s.method, s.url, s.body])).toEqual([
      ['POST', '/v1/models/pull', '{"id":"org/model"}'],
      ['GET', '/v1/models/pull/status?id=org%2Fmodel', ''],
      ['POST', '/v1/models/cancel', '{"id":"org/model"}'],
      ['POST', '/v1/models/activate', '{"id":"kokoro","kind":"voice"}'],
      ['POST', '/v1/models/delete', '{"id":"kokoro"}']
    ])
  })

  it('surfaces the gateway refusal text', async () => {
    const client = await serve({
      'POST /v1/models/delete': { status: 400, body: { success: false, error: 'Model is active' } }
    })
    const result = await client.remove('x')
    expect(!result.ok && result.error.message).toBe('Model is active')
  })

  it('falls back to a generic message when the error is not JSON', async () => {
    server = createServer((_req, res) => {
      res.writeHead(500)
      res.end('boom')
    })
    await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()))
    const client = new ModelsClient(
      fetchTransport,
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
    )
    const result = await client.cancel('x')
    expect(!result.ok && result.error.message).toBe('The gateway refused the request.')
  })
})
