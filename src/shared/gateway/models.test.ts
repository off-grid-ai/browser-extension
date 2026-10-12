import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTransport } from './fetch-transport'
import {
  formatBytes,
  KIND_LABEL,
  MODEL_TABS,
  ModelsClient,
  parseActive,
  parseCatalog,
  parseInstalled,
  parseSuccess,
  type ActiveModels
} from './models'
import { modelCards, textModelChoices } from './model-cards'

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
    const active = parseActive(
      '{"text":"gemma","speech":"kokoro","image":null,"computer_use":"ui-tars","transcription":""}'
    )
    expect(active).toEqual({
      text: 'gemma',
      voice: 'kokoro',
      image: null,
      computer_use: 'ui-tars',
      transcription: null
    })
  })

  it('labels every tab', () => {
    for (const kind of MODEL_TABS) {
      expect(KIND_LABEL[kind]).toBeTruthy()
    }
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

describe('formatBytes', () => {
  it.each([
    [0, '-'],
    [640e6, '640 MB'],
    [1, '1 MB'],
    [3.5e9, '3.5 GB']
  ])('%d -> %s', (n, s) => {
    expect(formatBytes(n)).toBe(s)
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

  it("takes the desktop's own active list: a decider and a specialist both count", async () => {
    // Reported: picking the Computer Use decider said the desktop did not confirm the switch.
    const client = await serve({
      'GET /v1/models/catalog': { body: CATALOG },
      'GET /v1/models/installed': { body: { installed: ['kokoro'] } },
      'GET /v1/models/active': { body: { computer_use: 'specialist' } },
      'GET /v1/models/active-ids': { body: { ids: ['specialist', 'decider'] } }
    })
    const result = await client.inventory()
    expect(result.ok && result.value.activeIds).toEqual(['specialist', 'decider'])
  })

  it('keeps working with a desktop that has no active list yet', async () => {
    const client = await serve({
      'GET /v1/models/catalog': { body: CATALOG },
      'GET /v1/models/installed': { body: { installed: [] } },
      'GET /v1/models/active': { body: {} }
    })
    const result = await client.inventory()
    expect(result.ok && 'activeIds' in result.value).toBe(false)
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

  it('activates with the desktop body shape', async () => {
    const client = await serve({ 'POST /v1/models/activate': { body: { success: true } } })
    expect((await client.activate('kokoro', 'voice')).ok).toBe(true)
    expect(seen.map((s) => [s.method, s.url, s.body])).toEqual([
      ['POST', '/v1/models/activate', '{"id":"kokoro","kind":"voice"}']
    ])
  })

  it('surfaces the gateway refusal text', async () => {
    const client = await serve({
      'POST /v1/models/activate': {
        status: 400,
        body: { success: false, error: 'Model is not installed' }
      }
    })
    const result = await client.activate('x', 'text')
    expect(!result.ok && result.error.message).toBe('Model is not installed')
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
    const result = await client.activate('x', 'text')
    expect(!result.ok && result.error.message).toBe('The gateway refused the request.')
  })
})

describe('Desktop model cards', () => {
  const catalog = parseCatalog(JSON.stringify(CATALOG))
  const input = {
    catalog,
    installed: [],
    active: NONE,
    modelsByTab: {
      text: [
        { id: 'sdxl', label: 'Desktop text choice', active: true },
        { id: 'new', label: 'New model', active: false }
      ],
      voice: [{ id: 'kokoro', label: 'Voice', active: true }]
    }
  }
  it('renders Desktop membership and active flags without local kind, installed or alias rules', () => {
    expect(modelCards(input, 'text').map((card) => [card.id, card.name, card.state])).toEqual([
      ['sdxl', 'Desktop text choice', 'active'],
      ['new', 'New model', 'installed']
    ])
    expect(modelCards(input, 'voice')[0]?.state).toBe('active')
    expect(modelCards(input, 'image')).toEqual([])
    expect(textModelChoices(input).current?.id).toBe('sdxl')
  })
  it('filters only display text', () => {
    expect(modelCards(input, 'text', ' new ').map((card) => card.id)).toEqual(['new'])
    expect(modelCards(input, 'text', 'missing')).toEqual([])
  })
  it('shows only the exact saved id for an older Desktop, disabled', () => {
    expect(
      modelCards({ catalog, installed: [], active: { ...NONE, image: 'weights.gguf' } }, 'image')
    ).toMatchObject([
      {
        id: 'weights.gguf',
        state: 'active',
        disabled: true,
        reason: 'Update Off Grid AI Desktop to change this'
      }
    ])
    expect(modelCards({ catalog, installed: [], active: NONE }, 'text')).toEqual([])
  })
  it('splits remote choices using display metadata', () => {
    const remote = parseCatalog(
      '{"models":[{"id":"r","name":"Remote","kind":"text","remoteServerId":"server"}]}'
    )
    expect(
      textModelChoices({
        ...input,
        catalog: remote,
        modelsByTab: { text: [{ id: 'r', label: 'Remote', active: false }] }
      })
    ).toMatchObject({ current: null, onDevice: [], remote: [{ id: 'r' }] })
  })
})
