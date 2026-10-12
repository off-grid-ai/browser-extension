// The gateway client.
//
// Depends on a Transport interface, not on `fetch`. Today there is exactly one real
// implementation (loopback fetch, wired in the background worker); the tests supply a
// second. That is a real seam with two implementations, not speculative abstraction —
// and it is what keeps a future in-browser fallback from requiring a rewrite. Do not
// build that fallback until it is asked for (CLAUDE.md, question 1: YAGNI).

import { classify, type ClassifiedError } from './errors'

export const DEFAULT_GATEWAY = 'http://127.0.0.1:7878/v1'

export interface TransportResponse {
  readonly ok: boolean
  readonly status: number
  text(): Promise<string>
  /** Yields the response body as decoded text chunks. */
  stream(): AsyncIterable<string>
}

export interface Transport {
  request(
    url: string,
    init: {
      method: string
      body?: string | Uint8Array
      headers?: Record<string, string>
      signal?: AbortSignal
    }
  ): Promise<TransportResponse>
}

/** Gateway kind metadata for display and media routes. Text availability comes from Desktop. */
export type ModelKind = 'chat' | 'vision' | 'image' | 'speech' | 'transcription' | 'unknown'

const KNOWN_KINDS: ReadonlySet<string> = new Set([
  'chat',
  'vision',
  'image',
  'speech',
  'transcription'
])

export interface Model {
  readonly id: string
  readonly ownedBy: string
  readonly kind: ModelKind
  /** What the runtime says the model can do (e.g. 'vision', 'tools'), when it says. */
  readonly capabilities?: readonly string[]
  /** Voices a speech model offers. */
  readonly voices?: readonly string[]
}

/**
 * A short label for a model id.
 *
 * llama-server reports the id as an absolute weights PATH
 * ('/Users/.../models/gemma-4-E4B-it-Q4_K_M.gguf'), which is unreadable in a 400px picker.
 * Strip the directory and the .gguf suffix; leave a catalog-style id ('unsloth/gemma-4') as
 * it is, since that is already the name a user recognizes.
 */
export function modelLabel(id: string): string {
  // Path-ness is decided FIRST, on both separators. Checking for '/' before anything else
  // silently skipped Windows paths, which use backslashes and would have rendered in full.
  const looksLikePath =
    id.startsWith('/') || /^[A-Za-z]:[\\/]/.test(id) || id.includes('\\') || /\.gguf$/i.test(id)

  if (!looksLikePath) {
    // A catalog id such as 'unsloth/gemma-4-E4B-it-GGUF' — already the recognizable name.
    return id
  }

  const leaf = id.split(/[\\/]/).pop() ?? id
  return leaf.replace(/\.gguf$/i, '')
}

/** Gateway kind label for display only. Desktop availability controls image input. */
export function advertisesVision(model: Model | undefined): boolean {
  return model?.kind === 'vision'
}

/** Desktop's active model availability is the only image-attachment signal. */
export function mayAcceptImages(availability: { readonly vision: boolean } | undefined): boolean {
  return availability?.vision === true
}

/** A model is chat-capable only when Desktop names it as the active text model. */
export function isChatCapable(model: Model, activeModelId?: string | null): boolean {
  return model.id === activeModelId
}

/** Normalize `GET /v1/models`. The gateway returns OpenAI's envelope plus `kind`. */
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : []

export function parseModels(body: string): Model[] {
  const parsed = JSON.parse(body) as { data?: Array<Record<string, unknown>> }
  return (parsed.data ?? [])
    .filter((m): m is Record<string, unknown> & { id: string } => typeof m.id === 'string')
    .map((m) => {
      const capabilities = strings(m.capabilities)
      const voices = strings(m.voices)
      return {
        id: m.id,
        ownedBy: typeof m.owned_by === 'string' ? m.owned_by : 'local',
        // 'unknown' rather than defaulting to 'chat': an unrecognized kind means a gateway
        // newer than this extension, and quietly calling it a chat model would put a
        // transcription engine in the chat picker.
        kind:
          typeof m.kind === 'string' && KNOWN_KINDS.has(m.kind) ? (m.kind as ModelKind) : 'unknown',
        ...(capabilities.length ? { capabilities } : {}),
        ...(voices.length ? { voices } : {})
      }
    })
}

export class GatewayClient {
  constructor(
    private readonly transport: Transport,
    private readonly baseUrl: string = DEFAULT_GATEWAY
  ) {}

  /** Is the gateway up and is it actually ours? */
  async probe(): Promise<
    { reachable: true; models: Model[] } | { reachable: false; error: ClassifiedError }
  > {
    try {
      const res = await this.transport.request(`${this.baseUrl}/models`, { method: 'GET' })
      if (!res.ok) {
        return { reachable: false, error: classify({ status: res.status, body: await res.text() }) }
      }
      return { reachable: true, models: parseModels(await res.text()) }
    } catch (error) {
      return { reachable: false, error: classify({ error }) }
    }
  }
}
