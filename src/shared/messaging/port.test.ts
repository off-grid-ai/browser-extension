import { describe, expect, it } from 'vitest'
import { CHAT_PORT, parseCommand, parseEvent, portFrame } from './port'

const start = (over: Record<string, unknown> = {}) =>
  portFrame({ type: 'start', prompt: 'summarize', model: 'qwen3', ...over })

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='

describe('parseCommand', () => {
  it('accepts a minimal start', () => {
    expect(parseCommand(start())).toEqual({ type: 'start', prompt: 'summarize', model: 'qwen3' })
  })

  it('accepts a cancel', () => {
    expect(parseCommand(portFrame({ type: 'cancel' }))).toEqual({ type: 'cancel' })
  })

  it('carries page text when present', () => {
    const cmd = parseCommand(start({ pageText: 'article body' }))
    expect(cmd).toMatchObject({ pageText: 'article body' })
  })

  it('omits absent optional fields rather than setting them to undefined', () => {
    // exactOptionalPropertyTypes is on; an explicit `undefined` would not satisfy it, and
    // JSON.stringify of the request body would differ.
    const cmd = parseCommand(start())
    expect('pageText' in (cmd as object)).toBe(false)
    expect('imageDataUrl' in (cmd as object)).toBe(false)
  })

  it('accepts an empty-string pageText, which is different from absent', () => {
    // A page that genuinely extracted to nothing is a real state the UI reports; it must
    // not be conflated with "the user did not enable page context".
    expect(parseCommand(start({ pageText: '' }))).toMatchObject({ pageText: '' })
  })

  it.each([
    ['a missing prompt', { prompt: undefined }],
    ['an empty prompt', { prompt: '' }],
    ['a non-string prompt', { prompt: 42 }],
    ['a missing model', { model: undefined }],
    ['an empty model', { model: '' }],
    ['a non-string pageText', { pageText: 99 }]
  ])('rejects %s', (_label, over) => {
    expect(parseCommand(start(over))).toBeNull()
  })

  it.each([
    ['null', null],
    ['an unenveloped frame', { type: 'cancel' }],
    ['a foreign source', { source: 'evil', frame: { type: 'cancel' } }],
    ['an unknown type', portFrame({ type: 'exfiltrate' })],
    ['a missing frame', { source: 'offgrid' }]
  ])('rejects %s', (_label, input) => {
    expect(parseCommand(input)).toBeNull()
  })

  describe('image data URI validation', () => {
    it('accepts a png', () => {
      expect(parseCommand(start({ imageDataUrl: PNG }))).toMatchObject({ imageDataUrl: PNG })
    })

    it('accepts a jpeg', () => {
      const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
      expect(parseCommand(start({ imageDataUrl: jpeg }))).toMatchObject({ imageDataUrl: jpeg })
    })

    // These are the cases a `startsWith('data:image')` check would wave through. The value
    // ends up in an HTTP body sent to the gateway, so the allowlist is strict.
    it.each([
      ['svg+xml, which can carry script', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='],
      ['a non-image mime', 'data:text/html;base64,PGh0bWw+'],
      ['a bare url', 'https://example.com/x.png'],
      ['a non-base64 payload', 'data:image/png,rawbytes'],
      ['base64 with illegal characters', 'data:image/png;base64,not valid!!'],
      ['an empty payload', 'data:image/png;base64,'],
      ['a plain string', 'screenshot']
    ])('rejects %s', (_label, value) => {
      expect(parseCommand(start({ imageDataUrl: value }))).toBeNull()
    })
  })
})

describe('parseEvent', () => {
  it('parses a delta', () => {
    expect(parseEvent(portFrame({ type: 'delta', content: 'hi', reasoning: '' }))).toEqual({
      type: 'delta',
      content: 'hi',
      reasoning: ''
    })
  })

  it('parses done', () => {
    expect(parseEvent(portFrame({ type: 'done' }))).toEqual({ type: 'done' })
  })

  it('parses an error', () => {
    expect(parseEvent(portFrame({ type: 'error', kind: 'aborted', message: 'Stopped.' }))).toEqual({
      type: 'error',
      kind: 'aborted',
      message: 'Stopped.'
    })
  })

  it('parses accepted and coerces the flags to booleans', () => {
    expect(parseEvent(portFrame({ type: 'accepted', usedPageText: true }))).toEqual({
      type: 'accepted',
      usedPageText: true,
      usedImage: false
    })
  })

  it.each([
    ['a delta with no content field', portFrame({ type: 'delta', reasoning: '' })],
    ['a delta with non-string reasoning', portFrame({ type: 'delta', content: 'a', reasoning: 1 })],
    ['an error with no message', portFrame({ type: 'error', kind: 'x' })],
    ['an error with an empty kind', portFrame({ type: 'error', kind: '', message: 'm' })],
    ['an unknown type', portFrame({ type: 'surprise' })],
    ['a foreign source', { source: 'evil', frame: { type: 'done' } }]
  ])('rejects %s', (_label, input) => {
    expect(parseEvent(input)).toBeNull()
  })
})

describe('CHAT_PORT', () => {
  it('is a stable name both sides agree on', () => {
    // Imported by the worker and the panel; asserted against the constant rather than a
    // re-typed literal so a rename cannot half-land.
    expect(CHAT_PORT).toBe('offgrid-chat')
  })
})
