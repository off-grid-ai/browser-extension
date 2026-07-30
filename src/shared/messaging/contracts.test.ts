import { describe, expect, it } from 'vitest'
import { envelope, MESSAGE_SOURCE, parseRequest } from './contracts'

describe('parseRequest', () => {
  it('accepts a well-formed request', () => {
    expect(parseRequest(envelope({ type: 'probe' }))).toEqual({ type: 'probe' })
  })

  it('accepts a chat request with all required fields', () => {
    const msg = envelope({ type: 'chat', prompt: 'summarize', pageText: 'body', model: 'qwen3' })
    expect(parseRequest(msg)).toMatchObject({ type: 'chat', model: 'qwen3' })
  })

  // These are the security cases. The channel is shared with every other extension and
  // reachable from a context the page can influence, so anything unrecognized is dropped.
  it.each([
    ['null', null],
    ['a primitive', 'probe'],
    ['an unenveloped payload', { type: 'probe' }],
    ['a foreign source', { source: 'other', payload: { type: 'probe' } }],
    ['a missing payload', { source: MESSAGE_SOURCE }],
    ['an unknown type', envelope({ type: 'exfiltrate' })],
    ['a non-string type', envelope({ type: 42 })]
  ])('rejects %s', (_label, input) => {
    expect(parseRequest(input)).toBeNull()
  })

  it('rejects a chat request missing pageText rather than sending undefined to the model', () => {
    expect(parseRequest(envelope({ type: 'chat', prompt: 'p', model: 'm' }))).toBeNull()
  })

  it('rejects a chat request whose model is not a string', () => {
    expect(
      parseRequest(envelope({ type: 'chat', prompt: 'p', pageText: 't', model: 1 }))
    ).toBeNull()
  })

  it('rejects a cancel with no requestId', () => {
    expect(parseRequest(envelope({ type: 'cancel' }))).toBeNull()
  })
})

describe('envelope', () => {
  it('stamps the source so the other side can filter foreign traffic', () => {
    expect(envelope({ type: 'probe' }).source).toBe(MESSAGE_SOURCE)
  })
})
