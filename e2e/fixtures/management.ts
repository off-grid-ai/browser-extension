// Stub for the gateway's non-chat routes: model management, settings, voices, speech,
// transcription and image generation. Same wire shapes as desktop model-server.ts, kept in
// its own module so gateway.ts stays about chat streaming.
//
// Synthetic data only (CLAUDE.md "E2E — synthetic data only").

import type { IncomingMessage, ServerResponse } from 'node:http'

import { syntheticPng } from './png'

// A synthetic PNG and a short silent WAV, so media responses are real decodable files.
export const PNG_B64 = syntheticPng()
const WAV_B64 = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='

export interface ManagementState {
  installed: Set<string>
  active: Record<string, string | null>
  settings: Record<string, unknown>
  /** Polls remaining before a pull reports completed. */
  pulls: Map<string, number>
  /** Request log for assertions: "METHOD /path body". */
  log: string[]
}

export function createManagementState(): ManagementState {
  return {
    installed: new Set(['stub-model', 'kokoro']),
    active: { text: 'stub-model', speech: 'kokoro', image: null, transcription: null },
    settings: {
      temperature: 0.7,
      topP: 0.95,
      topK: 40,
      minP: 0.05,
      repeatPenalty: 1.1,
      ctxSize: 16384,
      maxTokens: 0,
      systemPrompt: '',
      kvCacheType: 'f16',
      flashAttn: false,
      gpuLayers: 99,
      threads: 0,
      batchSize: 512,
      modelMaxCtx: 32768
    },
    pulls: new Map(),
    log: []
  }
}

const CATALOG = {
  kinds: ['text', 'image', 'voice', 'transcription', 'computer_use'],
  models: [
    {
      id: 'stub-model',
      name: 'Stub Model 4B',
      kind: 'text',
      org: 'Off Grid',
      params: 4,
      tags: ['Fast'],
      files: [{ name: 'm.gguf', sizeBytes: 2_400_000_000 }]
    },
    {
      id: 'stub-coder',
      name: 'Stub Coder 7B',
      kind: 'text',
      org: 'Off Grid',
      params: 7,
      tags: ['Coding'],
      files: [{ name: 'c.gguf', sizeBytes: 4_100_000_000 }]
    },
    {
      id: 'stub-large',
      name: 'Stub Large 27B',
      kind: 'text',
      org: 'Off Grid',
      params: 27,
      files: [{ name: 'l.gguf', sizeBytes: 16_000_000_000 }]
    },
    {
      id: 'remote-gemini',
      name: 'Gemini Flash (demo)',
      kind: 'text',
      org: 'OpenRouter',
      remoteServerId: 'openrouter',
      tags: ['Vision']
    },
    {
      id: 'stub-image',
      name: 'Stub Diffusion',
      kind: 'image',
      files: [{ name: 'i.gguf', sizeBytes: 3_000_000_000 }]
    },
    {
      id: 'kokoro',
      name: 'Kokoro 82M',
      kind: 'voice',
      files: [{ name: 'k.onnx', sizeBytes: 330_000_000 }]
    },
    {
      id: 'whisper-base',
      name: 'Whisper Base',
      kind: 'transcription',
      files: [{ name: 'w.bin', sizeBytes: 148_000_000 }]
    }
  ]
}

function send(res: ServerResponse, status: number, body: unknown, type = 'application/json') {
  res.writeHead(status, { 'content-type': type })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let raw = ''
    req.setEncoding('latin1')
    req.on('data', (c: string) => (raw += c))
    req.on('end', () => resolve(raw))
  })
}

type Route = (body: string, state: ManagementState, res: ServerResponse) => void

const ROUTES: Record<string, Route> = {
  'GET /v1/models/catalog': (_b, _s, res) => send(res, 200, CATALOG),
  'GET /v1/models/installed': (_b, s, res) => send(res, 200, { installed: [...s.installed] }),
  'GET /v1/models/active': (_b, s, res) => send(res, 200, s.active),
  'POST /v1/models/pull': (b, s, res) => {
    s.pulls.set(JSON.parse(b).id, 2)
    send(res, 202, { status: 'started' })
  },
  'POST /v1/models/cancel': (b, s, res) => {
    s.pulls.delete(JSON.parse(b).id)
    send(res, 200, { cancelled: true })
  },
  'POST /v1/models/activate': (b, s, res) => {
    const { id, kind } = JSON.parse(b) as { id: string; kind: string }
    s.active[kind === 'voice' ? 'speech' : kind] = id
    send(res, 200, { success: true })
  },
  'POST /v1/models/delete': (b, s, res) => {
    const { id } = JSON.parse(b) as { id: string }
    if (Object.values(s.active).includes(id)) {
      send(res, 400, { success: false, error: 'Switch to another model before deleting' })
      return
    }
    s.installed.delete(id)
    send(res, 200, { success: true })
  },
  'GET /v1/settings': (_b, s, res) => send(res, 200, s.settings),
  'POST /v1/settings': (b, s, res) => {
    s.settings = { ...s.settings, ...JSON.parse(b) }
    send(res, 200, { success: true, settings: s.settings })
  },
  'GET /v1/audio/voices': (_b, _s, res) => send(res, 200, { voices: ['af_heart', 'bm_george'] }),
  'POST /v1/audio/speech': (_b, _s, res) =>
    send(res, 200, { audio: `data:audio/wav;base64,${WAV_B64}`, format: 'wav' }),
  'POST /v1/audio/transcriptions': (b, _s, res) =>
    b.includes('filename="recording.')
      ? send(res, 200, { text: 'what is on this page' })
      : send(res, 400, { error: 'No audio file in "file" field.' }),
  'POST /v1/images/generations': (_b, _s, res) => send(res, 200, { data: [{ b64_json: PNG_B64 }] })
}

/** Handle a management route. Returns false when the URL is not one of ours. */
export function handleManagement(
  req: IncomingMessage,
  res: ServerResponse,
  state: ManagementState
): boolean {
  const url = req.url ?? ''
  if (req.method === 'GET' && url.startsWith('/v1/models/pull/status')) {
    const id = new URL(url, 'http://x').searchParams.get('id') ?? ''
    const left = state.pulls.get(id)
    if (left === undefined) {
      send(res, 200, { status: 'idle' })
    } else if (left <= 0) {
      state.pulls.delete(id)
      state.installed.add(id)
      send(res, 200, { status: 'completed', percent: 100 })
    } else {
      state.pulls.set(id, left - 1)
      send(res, 200, {
        status: 'downloading',
        percent: 50,
        downloadedBytes: 2e9,
        totalBytes: 4e9,
        bytesPerSecond: 5e7
      })
    }
    return true
  }
  const route = ROUTES[`${req.method} ${url}`]
  if (!route) {
    return false
  }
  void readBody(req).then((body) => {
    state.log.push(`${req.method} ${url} ${body.length > 200 ? `${body.length}b` : body}`)
    route(body, state, res)
  })
  return true
}
