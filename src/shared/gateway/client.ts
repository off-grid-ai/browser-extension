// Shared transport and model display contracts. All model calls use the Desktop link.
//
// Depends on a Transport interface, not on `fetch`. Today there is exactly one real
// implementation (loopback fetch, wired in the background worker); the tests supply a
// second. That is a real seam with two implementations, not speculative abstraction —
// and it is what keeps a future in-browser fallback from requiring a rewrite. Do not
// build that fallback until it is asked for (CLAUDE.md, question 1: YAGNI).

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
