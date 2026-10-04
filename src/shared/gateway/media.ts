// The non-chat modalities: speech-to-text, text-to-speech, text-to-image.
//
// A second client on the same Transport seam as GatewayClient rather than more methods on
// it: one class per responsibility, and client.ts stays about chat. Pure — request shaping
// and response parsing are plain functions, tested without a network.
//
// Wire shapes are the desktop gateway's (desktop src/main/model-server.ts):
//   POST /v1/audio/transcriptions  multipart "file"              -> { text }
//   POST /v1/audio/speech          { input, voice?, response_format: 'json' } -> { audio: dataUrl }
//   POST /v1/images/generations    { prompt, response_format: 'b64_json' } -> { data: [{ b64_json }] }

import { classify, type ClassifiedError } from './errors'
import { DEFAULT_GATEWAY, type Transport } from './client'

export type MediaResult<T> = { ok: true; value: T } | { ok: false; error: ClassifiedError }

/** Recording formats the desktop's ffmpeg decoder accepts. */
const AUDIO_DATA_URL =
  /^data:audio\/(webm|ogg|mp4|wav)(;codecs=[\w.,-]+)?;base64,([A-Za-z0-9+/]+=*)$/

export const MAX_SPEECH_CHARS = 4000
export const MAX_IMAGE_PROMPT_CHARS = 1000

export function isAudioDataUrl(value: string): boolean {
  return AUDIO_DATA_URL.test(value)
}

/** Decode base64 into bytes. atob exists in workers, pages and Node 16+. */
export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

/**
 * A multipart/form-data body with one file part, built by hand.
 *
 * FormData would do this in a page, but building the bytes here keeps the Transport seam a
 * plain (url, body) call that a test transport can inspect, and keeps this module free of
 * any API a worker might lack.
 */
export function multipartBody(
  file: { readonly name: string; readonly type: string; readonly bytes: Uint8Array },
  boundary: string
): { contentType: string; body: Uint8Array } {
  const enc = new TextEncoder()
  const head = enc.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`
  )
  const tail = enc.encode(`\r\n--${boundary}--\r\n`)
  const body = new Uint8Array(head.length + file.bytes.length + tail.length)
  body.set(head, 0)
  body.set(file.bytes, head.length)
  body.set(tail, head.length + file.bytes.length)
  return { contentType: `multipart/form-data; boundary=${boundary}`, body }
}

/** Split a validated audio data URL into what the multipart part needs. */
export function audioFile(dataUrl: string): { name: string; type: string; bytes: Uint8Array } {
  const match = AUDIO_DATA_URL.exec(dataUrl)
  if (!match) {
    throw new Error('Not a supported audio recording.')
  }
  const ext = match[1] === 'mp4' ? 'm4a' : (match[1] as string)
  return {
    name: `recording.${ext}`,
    type: `audio/${match[1]}`,
    bytes: base64ToBytes(match[3] as string)
  }
}

export function parseTranscription(body: string): string {
  const parsed = JSON.parse(body) as { text?: unknown }
  if (typeof parsed.text !== 'string') {
    throw new Error('Transcription response had no text.')
  }
  return parsed.text.trim()
}

/**
 * Text a voice should actually say.
 *
 * Answers are markdown. Read verbatim, a voice says "asterisk asterisk" and spells out every
 * code fence. Strip the syntax, drop code blocks (not speakable), and cap the length.
 */
export function speakableText(markdown: string): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > MAX_SPEECH_CHARS ? text.slice(0, MAX_SPEECH_CHARS) : text
}

export function speechBody(text: string, voice?: string): string {
  return JSON.stringify({ input: text, response_format: 'json', ...(voice ? { voice } : {}) })
}

const WAV_DATA_URL = /^data:audio\/(wav|x-wav|mpeg);base64,[A-Za-z0-9+/]+=*$/

export function parseSpeech(body: string): string {
  const parsed = JSON.parse(body) as { audio?: unknown }
  if (typeof parsed.audio !== 'string' || !WAV_DATA_URL.test(parsed.audio)) {
    throw new Error('Speech response had no audio.')
  }
  return parsed.audio
}

export function imageBody(prompt: string): string {
  return JSON.stringify({ prompt, response_format: 'b64_json' })
}

export function parseImage(body: string): string {
  const parsed = JSON.parse(body) as { data?: Array<{ b64_json?: unknown }> }
  const b64 = parsed.data?.[0]?.b64_json
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(b64)) {
    throw new Error('Image response had no image.')
  }
  return `data:image/png;base64,${b64}`
}

/** The image-generation failure the gateway sends as a 501 when no diffusion model exists. */
const NO_IMAGE_MODEL: ClassifiedError = {
  kind: 'no-model-active',
  message:
    'No image model is installed. Install one from Models in Off Grid AI Desktop, then try again.',
  retryable: false
}

const BAD_RECORDING: ClassifiedError = {
  kind: 'generation-failed',
  message: 'The recording could not be read. Try recording again.',
  retryable: true
}

export class MediaClient {
  constructor(
    private readonly transport: Transport,
    private readonly baseUrl: string = DEFAULT_GATEWAY
  ) {}

  private async call<T>(
    path: string,
    init: { body: string | Uint8Array; headers: Record<string, string>; signal?: AbortSignal },
    parse: (body: string) => T
  ): Promise<MediaResult<T>> {
    try {
      const res = await this.transport.request(`${this.baseUrl}${path}`, {
        method: 'POST',
        ...init
      })
      const body = await res.text()
      if (!res.ok) {
        return {
          ok: false,
          error: res.status === 501 ? NO_IMAGE_MODEL : classify({ status: res.status, body })
        }
      }
      return { ok: true, value: parse(body) }
    } catch (error) {
      return { ok: false, error: classify({ error }) }
    }
  }

  transcribe(audioDataUrl: string): Promise<MediaResult<string>> {
    let multipart: { contentType: string; body: Uint8Array }
    try {
      multipart = multipartBody(audioFile(audioDataUrl), `offgrid${Date.now().toString(36)}`)
    } catch {
      return Promise.resolve({ ok: false, error: BAD_RECORDING })
    }
    return this.call(
      '/audio/transcriptions',
      { body: multipart.body, headers: { 'content-type': multipart.contentType } },
      parseTranscription
    )
  }

  speak(text: string, voice?: string): Promise<MediaResult<string>> {
    return this.call(
      '/audio/speech',
      { body: speechBody(text, voice), headers: { 'content-type': 'application/json' } },
      parseSpeech
    )
  }

  generateImage(prompt: string, signal?: AbortSignal): Promise<MediaResult<string>> {
    return this.call(
      '/images/generations',
      {
        body: imageBody(prompt),
        headers: { 'content-type': 'application/json' },
        ...(signal ? { signal } : {})
      },
      parseImage
    )
  }
}
