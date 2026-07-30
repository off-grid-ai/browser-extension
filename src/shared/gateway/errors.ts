// Turning a failure into something the popup can actually act on.
//
// "Request failed" is a useless message when there are four genuinely different causes
// with four different fixes. The user's next step depends entirely on which one it is, so
// classification is a product decision and lives here, tested, rather than in a catch
// block in the worker.

export type GatewayFailure =
  /** Nothing is listening on the port — desktop app not running. */
  | 'gateway-unreachable'
  /** Something answered but it was not the Off Grid gateway. */
  | 'not-the-gateway'
  /** Gateway is up but has no model activated for this modality. */
  | 'no-model-active'
  /** Gateway accepted the request then failed mid-generation. */
  | 'generation-failed'
  /** The stream was cut before a finish reason arrived. */
  | 'stream-interrupted'
  /** The user aborted. Not an error; must not be surfaced as one. */
  | 'aborted'

export interface ClassifiedError {
  readonly kind: GatewayFailure
  /** Shown to the user. Brand voice: state the mechanism and the next step. */
  readonly message: string
  /** Whether retrying the identical request could plausibly succeed. */
  readonly retryable: boolean
}

const MESSAGES: Record<GatewayFailure, { message: string; retryable: boolean }> = {
  'gateway-unreachable': {
    message:
      'Off Grid AI Desktop is not running. Start it, then try again - the extension talks to the gateway on 127.0.0.1:7878 and nothing else.',
    retryable: true
  },
  'not-the-gateway': {
    message:
      'Something else is using port 7878. Stop it, or change the gateway URL in the extension settings.',
    retryable: false
  },
  'no-model-active': {
    message: 'No model is active. Open Off Grid AI Desktop and activate a model, then try again.',
    retryable: true
  },
  'generation-failed': {
    message: 'The model stopped before finishing. Check Off Grid AI Desktop for the reason.',
    retryable: true
  },
  'stream-interrupted': {
    message: 'The connection dropped mid-response. The text above is what arrived.',
    retryable: true
  },
  aborted: {
    message: 'Stopped.',
    retryable: false
  }
}

export function describe(kind: GatewayFailure): ClassifiedError {
  const { message, retryable } = MESSAGES[kind]
  return { kind, message, retryable }
}

/**
 * Map a thrown value or an HTTP status onto a failure kind.
 *
 * `fetch` to a dead loopback port rejects with a TypeError rather than returning a
 * status, which is why this takes both shapes.
 */
export function classify(input: {
  error?: unknown
  status?: number
  body?: string
}): ClassifiedError {
  const { error, status, body } = input

  if (error !== undefined && error !== null) {
    if (isAbort(error)) {
      return describe('aborted')
    }
    // A connection refused / DNS-level failure surfaces as TypeError from fetch.
    return describe('gateway-unreachable')
  }

  if (status === undefined) {
    return describe('stream-interrupted')
  }

  if (status === 404 && !mentionsModel(body)) {
    // The port answered, but this is not our API surface.
    return describe('not-the-gateway')
  }

  if (status === 404 || status === 409 || mentionsModel(body)) {
    return describe('no-model-active')
  }

  // Everything else — a 5xx from the runtime, or a 4xx we shaped badly — is the same
  // story for the user: the gateway took the request and could not complete it. Do not
  // split this into per-status branches until a status implies a DIFFERENT next step.
  return describe('generation-failed')
}

/**
 * Classify a failure that happened AFTER the response was accepted.
 *
 * `classify` maps a thrown fetch error to `gateway-unreachable`, which is right for a
 * request that never connected and wrong once we are mid-stream: the gateway demonstrably
 * WAS there, so telling the user to start the desktop app sends them to fix something that
 * is not broken. Once bytes have flowed, a transport error means the stream was cut.
 */
export function classifyStreamFailure(error: unknown): ClassifiedError {
  return describe(isAbort(error) ? 'aborted' : 'stream-interrupted')
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

function mentionsModel(body: string | undefined): boolean {
  if (!body) {
    return false
  }
  const lower = body.toLowerCase()
  return (
    lower.includes('no model') ||
    lower.includes('model_not_found') ||
    lower.includes('no active model')
  )
}
