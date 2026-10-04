// SSE frame parsing for the gateway's streaming chat responses.
//
// Pure — no fetch, no extension APIs, no globals. It takes bytes-as-strings in and yields
// parsed deltas out, so the whole streaming contract can be exercised in-process. This is
// the "pull the pure part out" rule from CLAUDE.md: the network call is a four-line shell
// in client.ts; every decision about framing lives here where it can be tested.

/** A single parsed chunk of an assistant response. */
export interface StreamDelta {
  /** Text to append to the response so far. Empty for non-content frames. */
  readonly content: string
  /** Reasoning/thinking text, when the model emits it separately. */
  readonly reasoning: string
  /** Set once the server reports why generation stopped. */
  readonly finishReason: string | null
  /** What the server reported about the generation, on the frame that carries it. */
  readonly metrics?: GenerationMetrics
}

/** The desktop's "Generation details": what a finished answer cost. All optional. */
export interface GenerationMetrics {
  readonly model?: string
  readonly promptTokens?: number
  readonly completionTokens?: number
  readonly tokensPerSecond?: number
}

const count = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined

/**
 * OpenAI's `usage` (with stream_options.include_usage) and llama.cpp's `timings`, merged.
 * Undefined when the frame carries neither.
 */
export function parseMetrics(frame: {
  model?: unknown
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } | null
  timings?: { prompt_n?: unknown; predicted_n?: unknown; predicted_per_second?: unknown } | null
}): GenerationMetrics | undefined {
  const usage = frame.usage ?? undefined
  const timings = frame.timings ?? undefined
  if (!usage && !timings) {
    return undefined
  }
  const out: Record<string, unknown> = {
    model: typeof frame.model === 'string' && frame.model ? frame.model : undefined,
    promptTokens: count(usage?.prompt_tokens) ?? count(timings?.prompt_n),
    completionTokens: count(usage?.completion_tokens) ?? count(timings?.predicted_n),
    tokensPerSecond: count(timings?.predicted_per_second)
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined))
}

/** The sentinel the OpenAI wire format uses to close a stream. */
export const DONE_SENTINEL = '[DONE]'

/**
 * Split a growing buffer into complete SSE events, returning the leftover partial.
 *
 * A network chunk can end mid-event, so the caller keeps `rest` and prepends it to the
 * next chunk. Both \n\n and \r\n\r\n are accepted: the spec says \n\n, but proxies
 * normalize line endings and a stream that silently stops parsing is a miserable bug.
 */
export function splitEvents(buffer: string): { events: string[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n')
  const parts = normalized.split('\n\n')
  const rest = parts.pop() ?? ''
  return { events: parts.filter((p) => p.trim().length > 0), rest }
}

/**
 * Extract the `data:` payload from one SSE event block.
 *
 * Returns null for comment/heartbeat frames (`: ping`) and for events carrying no data
 * field — both are legal and must not be treated as errors.
 */
export function dataPayload(event: string): string | null {
  const lines = event.split('\n')
  const data: string[] = []

  for (const line of lines) {
    if (line.startsWith(':')) {
      continue
    }
    if (line.startsWith('data:')) {
      // Per the SSE spec, exactly ONE leading space is removed — not all leading
      // whitespace. This is not pedantry: a model token is frequently " word", and
      // trimStart() would silently eat the space, running words together in the output.
      const value = line.slice('data:'.length)
      data.push(value.startsWith(' ') ? value.slice(1) : value)
    }
  }

  return data.length > 0 ? data.join('\n') : null
}

/**
 * Parse one data payload into a delta.
 *
 * Returns null for the [DONE] sentinel and for frames that carry no usable delta.
 * A malformed JSON frame throws — the caller decides whether to abort the stream or skip,
 * and swallowing it here would hide a real gateway contract break.
 */
export function parseDelta(payload: string): StreamDelta | null {
  if (payload === DONE_SENTINEL) {
    return null
  }

  const frame = JSON.parse(payload) as {
    choices?: Array<{
      delta?: { content?: string | null; reasoning_content?: string | null }
      finish_reason?: string | null
    }>
  } & Parameters<typeof parseMetrics>[0]

  const choice = frame.choices?.[0]
  const metrics = parseMetrics(frame)
  if (!choice) {
    // The usage frame of include_usage comes with no choices.
    return metrics ? { content: '', reasoning: '', finishReason: null, metrics } : null
  }

  return {
    content: choice.delta?.content ?? '',
    reasoning: choice.delta?.reasoning_content ?? '',
    finishReason: choice.finish_reason ?? null,
    ...(metrics ? { metrics } : {})
  }
}

/**
 * Feed a chunk of stream text through the full pipeline.
 *
 * Returns the deltas it could parse plus the leftover buffer. Frames that fail to parse
 * are reported separately rather than thrown, so one bad frame mid-stream does not
 * discard the tokens that arrived with it.
 */
export function consumeChunk(
  previousRest: string,
  chunk: string
): { deltas: StreamDelta[]; rest: string; done: boolean; malformed: string[] } {
  const { events, rest } = splitEvents(previousRest + chunk)
  const deltas: StreamDelta[] = []
  const malformed: string[] = []
  let done = false

  for (const event of events) {
    const payload = dataPayload(event)
    if (payload === null) {
      continue
    }
    if (payload === DONE_SENTINEL) {
      done = true
      continue
    }
    try {
      const delta = parseDelta(payload)
      if (delta) {
        deltas.push(delta)
      }
    } catch {
      malformed.push(payload)
    }
  }

  return { deltas, rest, done, malformed }
}
