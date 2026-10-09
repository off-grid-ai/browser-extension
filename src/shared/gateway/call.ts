// One request, one parsed result, failures classified. Shared by every non-streaming client
// (media, models, settings) so the "call, check status, parse, classify" sequence exists once.

import { classify, type ClassifiedError } from './errors'
import type { Transport } from './client'

export type GatewayResult<T> = { ok: true; value: T } | { ok: false; error: ClassifiedError }

export interface CallInit {
  readonly method: 'GET' | 'POST'
  readonly body?: string | Uint8Array
  readonly headers?: Record<string, string>
  readonly signal?: AbortSignal
}

/** Turn a non-2xx response into an error. Defaults to the shared classifier. */
export type FailureMapper = (status: number, body: string) => ClassifiedError

const defaultFailure: FailureMapper = (status, body) => classify({ status, body })

export interface CallSpec<T> {
  readonly url: string
  readonly init: CallInit
  readonly parse: (body: string) => T
  readonly onFailure?: FailureMapper
}

export async function call<T>(
  transport: Transport,
  { url, init, parse, onFailure = defaultFailure }: CallSpec<T>
): Promise<GatewayResult<T>> {
  try {
    const res = await transport.request(url, init)
    const body = await res.text()
    if (!res.ok) {
      return { ok: false, error: onFailure(res.status, body) }
    }
    return { ok: true, value: parse(body) }
  } catch (error) {
    // A parse failure on a 2xx lands here too: the gateway answered with something we do
    // not understand, which classify() reports as unreachable-or-wrong rather than crashing.
    return { ok: false, error: classify({ error }) }
  }
}

export function jsonPost(body: unknown): CallInit {
  return {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' }
  }
}
