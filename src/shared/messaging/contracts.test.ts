import { describe, expect, it } from 'vitest'
import { envelope, MESSAGE_SOURCE, parseRequest } from './contracts'

describe('parseRequest', () => {
  it.each(['probe', 'listModels', 'pageText', 'capture'])('accepts %s', (type) => {
    expect(parseRequest(envelope({ type }))).toEqual({ type })
  })

  // These are the security cases. The channel is shared with every other extension and
  // reachable from a context the page can influence, so anything unrecognized is dropped.
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a primitive', 'probe'],
    ['an array', []],
    ['an unenveloped payload', { type: 'probe' }],
    ['a foreign source', { source: 'other', payload: { type: 'probe' } }],
    ['a missing payload', { source: MESSAGE_SOURCE }],
    ['a null payload', { source: MESSAGE_SOURCE, payload: null }],
    ['a primitive payload', { source: MESSAGE_SOURCE, payload: 'probe' }],
    ['an unknown type', envelope({ type: 'exfiltrate' })],
    ['a non-string type', envelope({ type: 42 })],
    ['a missing type', envelope({})],
    ['the streaming chat type, which belongs on the port channel', envelope({ type: 'chat' })]
  ])('rejects %s', (_label, input) => {
    expect(parseRequest(input)).toBeNull()
  })

  it('returns a clean object, not the caller-supplied one', () => {
    // A cast would let attacker-controlled extra properties ride into the worker. The
    // validator rebuilds the value from the fields it verified.
    const hostile = envelope({ type: 'probe', __proto__: { polluted: true }, extra: 'payload' })
    const parsed = parseRequest(hostile)
    expect(parsed).toEqual({ type: 'probe' })
    expect(Object.keys(parsed as object)).toEqual(['type'])
  })
})

describe('envelope', () => {
  it('stamps the source so the other side can filter foreign traffic', () => {
    expect(envelope({ type: 'probe' }).source).toBe(MESSAGE_SOURCE)
  })

  it('round-trips through parseRequest', () => {
    // Guards the pair together: a change to either side that breaks the other fails here.
    expect(parseRequest(envelope({ type: 'capture' }))).toEqual({ type: 'capture' })
  })
})
