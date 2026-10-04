import { describe, expect, it } from 'vitest'
import {
  INTERACTIVE_TIMEOUT_MS,
  LOOKUP_TIMEOUT_MS,
  PendingRequests,
  VaultRequestError,
  newRequestId,
  timeoutFor
} from './correlator'

describe('timeoutFor', () => {
  it('gives requests that wait on a human the long timeout', () => {
    for (const t of ['reveal', 'requestUnlock', 'saveLogin', 'pairingCode', 'get'] as const) {
      expect(timeoutFor(t)).toBe(INTERACTIVE_TIMEOUT_MS)
    }
  })
  it('gives plain lookups the short timeout', () => {
    for (const t of ['status', 'match', 'list', 'audit', 'lock'] as const) {
      expect(timeoutFor(t)).toBe(LOOKUP_TIMEOUT_MS)
    }
  })
})

describe('PendingRequests', () => {
  it('resolves the matching request with its response', async () => {
    const p = new PendingRequests()
    const promise = p.register({ id: 'r1', type: 'status' }, 0)
    expect(p.size).toBe(1)
    expect(p.receive({ id: 'r1', type: 'status', state: 'unlocked' })).toBe('resolved')
    await expect(promise).resolves.toEqual({ id: 'r1', type: 'status', state: 'unlocked' })
    expect(p.size).toBe(0)
  })

  it('resolves with denied, which callers branch on', async () => {
    const p = new PendingRequests()
    const promise = p.register({ id: 'r1', type: 'reveal', uuid: 'u', origin: 'https://a.com' }, 0)
    p.receive({ id: 'r1', type: 'denied', reason: 'user_rejected' })
    await expect(promise).resolves.toMatchObject({ type: 'denied' })
  })

  it('reports an unknown id and leaves pending requests alone', () => {
    const p = new PendingRequests()
    void p.register({ id: 'r1', type: 'status' }, 0)
    expect(p.receive({ id: 'other', type: 'deleted' })).toBe('unknown_id')
    expect(p.size).toBe(1)
  })

  it('rejects a response of the wrong type for the request', async () => {
    const p = new PendingRequests()
    const promise = p.register({ id: 'r1', type: 'match', origin: 'https://a.com' }, 0)
    expect(p.receive({ id: 'r1', type: 'credential', username: 'u', password: 'p' })).toBe(
      'mismatched'
    )
    await expect(promise).rejects.toMatchObject({ code: 'mismatched_response' })
  })

  it('a mismatch error message names types only, never frame content', async () => {
    const p = new PendingRequests()
    const promise = p.register({ id: 'r1', type: 'status' }, 0)
    p.receive({ id: 'r1', type: 'credential', username: 'u', password: 'hunter2' })
    const err = (await promise.catch((e: unknown) => e)) as Error
    expect(err.message).not.toContain('hunter2')
  })

  it('rejects a duplicate in-flight id', async () => {
    const p = new PendingRequests()
    void p.register({ id: 'r1', type: 'status' }, 0)
    await expect(p.register({ id: 'r1', type: 'status' }, 0)).rejects.toMatchObject({
      code: 'duplicate_id'
    })
  })

  it('times out at the deadline, not before', async () => {
    const p = new PendingRequests()
    const promise = p.register({ id: 'r1', type: 'status' }, 1000, 500)
    expect(p.sweep(1499)).toBe(0)
    expect(p.sweep(1500)).toBe(1)
    await expect(promise).rejects.toBeInstanceOf(VaultRequestError)
    await expect(promise).rejects.toMatchObject({ code: 'timeout' })
  })

  it('uses the per-type default timeout', async () => {
    const p = new PendingRequests()
    const promise = p.register({ id: 'r1', type: 'match', origin: 'https://a.com' }, 0)
    expect(p.nextDeadline()).toBe(LOOKUP_TIMEOUT_MS)
    p.sweep(LOOKUP_TIMEOUT_MS)
    await expect(promise).rejects.toMatchObject({ code: 'timeout' })
  })

  it('nextDeadline is the earliest pending deadline, null when idle', () => {
    const p = new PendingRequests()
    expect(p.nextDeadline()).toBeNull()
    void p.register({ id: 'a', type: 'status' }, 0, 300).catch(() => undefined)
    void p.register({ id: 'b', type: 'status' }, 0, 100).catch(() => undefined)
    void p.register({ id: 'c', type: 'status' }, 0, 200).catch(() => undefined)
    expect(p.nextDeadline()).toBe(100)
  })

  it('failAll rejects everything with disconnected', async () => {
    const p = new PendingRequests()
    const a = p.register({ id: 'a', type: 'status' }, 0)
    const b = p.register({ id: 'b', type: 'audit' }, 0)
    p.failAll()
    await expect(a).rejects.toMatchObject({ code: 'disconnected' })
    await expect(b).rejects.toMatchObject({ code: 'disconnected' })
    expect(p.size).toBe(0)
  })

  it('a late response after timeout is reported unknown', async () => {
    const p = new PendingRequests()
    const promise = p.register({ id: 'a', type: 'status' }, 0, 10)
    p.sweep(10)
    await promise.catch(() => undefined)
    expect(p.receive({ id: 'a', type: 'status', state: 'locked' })).toBe('unknown_id')
  })
})

describe('newRequestId', () => {
  it('returns distinct non-empty ids', () => {
    const a = newRequestId()
    expect(a.length).toBeGreaterThan(0)
    expect(newRequestId()).not.toBe(a)
  })
})
