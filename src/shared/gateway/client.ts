// The gateway client.
//
// Depends on a Transport interface, not on `fetch`. Today there is exactly one real
// implementation (loopback fetch, wired in the background worker); the tests supply a
// second. That is a real seam with two implementations, not speculative abstraction —
// and it is what keeps a future in-browser fallback from requiring a rewrite. Do not
// build that fallback until it is asked for (CLAUDE.md, question 1: YAGNI).

import { classify, type ClassifiedError } from './errors'
import { consumeChunk, type StreamDelta } from './sse'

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
    init: { method: string; body?: string; signal?: AbortSignal }
  ): Promise<TransportResponse>
}

export interface Model {
  readonly id: string
  readonly ownedBy: string
}

export interface ChatRequest {
  readonly model: string
  readonly messages: ReadonlyArray<{ role: 'system' | 'user' | 'assistant'; content: string }>
  readonly temperature?: number
}

/** Shape the wire body. Separated so the request contract is testable without a network. */
export function chatBody(req: ChatRequest): string {
  return JSON.stringify({
    model: req.model,
    messages: req.messages,
    stream: true,
    ...(req.temperature === undefined ? {} : { temperature: req.temperature })
  })
}

/** Normalize `GET /v1/models`. The gateway returns OpenAI's envelope. */
export function parseModels(body: string): Model[] {
  const parsed = JSON.parse(body) as { data?: Array<{ id?: unknown; owned_by?: unknown }> }
  return (parsed.data ?? [])
    .filter((m): m is { id: string; owned_by?: unknown } => typeof m.id === 'string')
    .map((m) => ({ id: m.id, ownedBy: typeof m.owned_by === 'string' ? m.owned_by : 'local' }))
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

  /**
   * Stream a chat completion.
   *
   * Yields deltas as they arrive. On failure it yields nothing further and returns the
   * classified error, so a caller can render partial text plus a reason rather than
   * throwing away what already arrived.
   */
  async *chat(
    req: ChatRequest,
    signal?: AbortSignal
  ): AsyncGenerator<StreamDelta, ClassifiedError | null> {
    let res: TransportResponse
    try {
      res = await this.transport.request(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        body: chatBody(req),
        ...(signal ? { signal } : {})
      })
    } catch (error) {
      return classify({ error })
    }

    if (!res.ok) {
      return classify({ status: res.status, body: await res.text() })
    }

    let rest = ''
    let finished = false

    try {
      for await (const chunk of res.stream()) {
        const parsed = consumeChunk(rest, chunk)
        rest = parsed.rest
        for (const delta of parsed.deltas) {
          yield delta
        }
        if (parsed.done) {
          finished = true
        }
      }
    } catch (error) {
      return classify({ error })
    }

    return finished ? null : classify({})
  }
}
