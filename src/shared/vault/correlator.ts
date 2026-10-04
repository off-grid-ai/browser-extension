// Pending-request correlator for the native-messaging port.
//
// Native messaging is one duplex stream; responses arrive tagged with the request id. This
// tracks in-flight ids, settles the matching promise, and decides timeouts. It owns no
// timer and no port: the shell feeds it `now` and incoming frames, and calls `sweep` on
// whatever schedule it likes (nextDeadline() says when). That keeps it testable in-process.

import { isResponseFor } from './protocol'
import type { ResponseFor, VaultRequest, VaultRequestType, VaultResponse } from './types'

/**
 * Requests that may wait on a human in the desktop window (approval, unlock prompt, pairing
 * confirmation). Everything else is a plain lookup and should answer quickly.
 */
export const INTERACTIVE_REQUESTS: ReadonlySet<VaultRequestType> = new Set<VaultRequestType>([
  'hello',
  'requestUnlock',
  'reveal',
  'get',
  'create',
  'update',
  'delete',
  'saveLogin',
  'generateTotp',
  'pairingCode'
])

export const INTERACTIVE_TIMEOUT_MS = 120_000
export const LOOKUP_TIMEOUT_MS = 10_000

export function timeoutFor(type: VaultRequestType): number {
  return INTERACTIVE_REQUESTS.has(type) ? INTERACTIVE_TIMEOUT_MS : LOOKUP_TIMEOUT_MS
}

export type VaultErrorCode = 'timeout' | 'disconnected' | 'duplicate_id' | 'mismatched_response'

/** Rejection reason for a pending request. Carries no frame content, so it is safe to log. */
export class VaultRequestError extends Error {
  readonly code: VaultErrorCode
  constructor(code: VaultErrorCode, message: string) {
    super(message)
    this.name = 'VaultRequestError'
    this.code = code
  }
}

interface Pending {
  readonly type: VaultRequestType
  readonly deadline: number
  readonly resolve: (r: VaultResponse) => void
  readonly reject: (e: VaultRequestError) => void
}

/** What `receive` did with a frame. The shell may log the kind, never the frame. */
export type ReceiveOutcome = 'resolved' | 'unknown_id' | 'mismatched'

export class PendingRequests {
  private readonly pending = new Map<string, Pending>()

  get size(): number {
    return this.pending.size
  }

  /**
   * Register a request just before posting it. The returned promise settles with the
   * desktop's answer (success, denied or error) or rejects with a VaultRequestError.
   */
  register<T extends VaultRequestType>(
    request: Extract<VaultRequest, { type: T }>,
    now: number,
    timeoutMs: number = timeoutFor(request.type)
  ): Promise<ResponseFor<T>> {
    if (this.pending.has(request.id)) {
      return Promise.reject(new VaultRequestError('duplicate_id', 'request id already in flight'))
    }
    return new Promise<ResponseFor<T>>((resolve, reject) => {
      this.pending.set(request.id, {
        type: request.type,
        deadline: now + timeoutMs,
        resolve: resolve as (r: VaultResponse) => void,
        reject
      })
    })
  }

  /** Feed one validated response frame. */
  receive(response: VaultResponse): ReceiveOutcome {
    const p = this.pending.get(response.id)
    if (p === undefined) {
      return 'unknown_id'
    }
    this.pending.delete(response.id)
    const got = response.type
    if (!isResponseFor(p.type, response)) {
      p.reject(new VaultRequestError('mismatched_response', `unexpected ${got} for ${p.type}`))
      return 'mismatched'
    }
    p.resolve(response)
    return 'resolved'
  }

  /** Reject every request whose deadline has passed. Returns how many timed out. */
  sweep(now: number): number {
    let expired = 0
    for (const [id, p] of this.pending) {
      if (p.deadline <= now) {
        this.pending.delete(id)
        p.reject(new VaultRequestError('timeout', `${p.type} timed out`))
        expired += 1
      }
    }
    return expired
  }

  /** Earliest deadline among in-flight requests, or null when idle. */
  nextDeadline(): number | null {
    let next: number | null = null
    for (const p of this.pending.values()) {
      if (next === null || p.deadline < next) {
        next = p.deadline
      }
    }
    return next
  }

  /** The port died: reject everything still waiting. */
  failAll(code: VaultErrorCode = 'disconnected'): void {
    const all = [...this.pending.values()]
    this.pending.clear()
    for (const p of all) {
      p.reject(new VaultRequestError(code, `${p.type} failed: ${code}`))
    }
  }
}

/** A fresh request id. Unique per port; carries no meaning. */
export function newRequestId(): string {
  return crypto.randomUUID()
}
