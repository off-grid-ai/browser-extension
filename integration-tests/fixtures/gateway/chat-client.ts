// Synthetic Desktop chat transport. Never imported by production.
import {
  DEFAULT_GATEWAY,
  type Transport,
  type TransportResponse
} from '../../../src/shared/gateway/client'
import {
  classify,
  classifyStreamFailure,
  type ClassifiedError
} from '../../../src/shared/gateway/errors'
import { consumeChunk, type StreamDelta } from './sse'

export interface ChatMessage {
  readonly role: 'system' | 'user' | 'assistant'
  readonly content: string
}

export interface ChatRequest {
  readonly model: string
  readonly messages: ReadonlyArray<ChatMessage>
  readonly temperature?: number
  /**
   * A validated image data URI to attach to the LAST user message.
   *
   * Attached at body-shaping time rather than carried through the message list because
   * multimodality is a wire-format concern: the same conversation is a flat string array
   * for a text model and an array of content parts for a vision model. Keeping the split
   * here means prompt.ts stays modality-agnostic and testable as plain strings.
   */
  readonly imageDataUrl?: string
  /** Ask the desktop to turn the model's thinking on or off. Omitted = the model's default. */
  readonly thinking?: boolean
  /** The desktop's Text settings as request fields (settings.ts requestOptions). */
  readonly options?: Readonly<Record<string, number>>
}

/** An OpenAI multimodal content part. */
type ContentPart =
  { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }

type WireMessage = { role: ChatMessage['role']; content: string | ContentPart[] }

/**
 * Attach an image to the last user message, as content parts.
 *
 * Text part first, image second: vision runtimes follow an instruction that precedes the
 * image markedly better than one that trails it.
 */
export function attachImage(
  messages: ReadonlyArray<ChatMessage>,
  imageDataUrl: string
): WireMessage[] {
  const out: WireMessage[] = messages.map((m) => ({ role: m.role, content: m.content }))

  // Find the last user message rather than assuming it is at the end — a caller could
  // legitimately append a trailing assistant prefill.
  let target = -1
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i]?.role === 'user') {
      target = i
      break
    }
  }
  if (target === -1) {
    return out
  }

  const existing = out[target]
  if (!existing || typeof existing.content !== 'string') {
    return out
  }

  out[target] = {
    role: existing.role,
    content: [
      { type: 'text', text: existing.content },
      { type: 'image_url', image_url: { url: imageDataUrl } }
    ]
  }
  return out
}

/** Shape the wire body. Separated so the request contract is testable without a network. */
export function chatBody(req: ChatRequest): string {
  const messages =
    req.imageDataUrl === undefined ? req.messages : attachImage(req.messages, req.imageDataUrl)

  return JSON.stringify({
    model: req.model,
    messages,
    stream: true,
    // Token counts for the answer's Generation details, on a final frame.
    stream_options: { include_usage: true },
    ...req.options,
    ...(req.temperature === undefined ? {} : { temperature: req.temperature }),
    // The desktop decides HOW to switch thinking for the loaded model; a client only says
    // WHETHER (desktop chat-payload.ts requestedThinking/applyThinkingPayload).
    ...(req.thinking === undefined
      ? {}
      : { chat_template_kwargs: { enable_thinking: req.thinking } })
  })
}

export class ChatClient {
  constructor(
    private readonly transport: Transport,
    private readonly baseUrl: string = DEFAULT_GATEWAY
  ) {}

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
      // Mid-stream, so NOT classify() — see classifyStreamFailure. The gateway was
      // demonstrably reachable a moment ago; reporting "start the desktop app" here would
      // send the user to fix something that is not broken.
      return classifyStreamFailure(error)
    }

    return finished ? null : classify({})
  }
}
