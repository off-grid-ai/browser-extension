import { describe, expect, it } from 'vitest'
import { consumeChunk, dataPayload, DONE_SENTINEL, parseDelta, splitEvents } from './sse'

// Gateway contract guard. The desktop repo can change its wire format under us; these
// assert the exact framing we depend on, so a breaking change surfaces here as a red test
// rather than as a silently-empty popup. See CLAUDE.md "Gateway contract guards".

const frame = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`
const contentFrame = (text: string) => frame({ choices: [{ delta: { content: text } }] })

describe('splitEvents', () => {
  it('splits complete events and keeps the partial tail', () => {
    const { events, rest } = splitEvents('data: a\n\ndata: b\n\ndata: par')
    expect(events).toEqual(['data: a', 'data: b'])
    expect(rest).toBe('data: par')
  })

  it('accepts CRLF line endings from normalizing proxies', () => {
    const { events, rest } = splitEvents('data: a\r\n\r\ndata: b\r\n\r\n')
    expect(events).toEqual(['data: a', 'data: b'])
    expect(rest).toBe('')
  })

  it('drops whitespace-only events rather than emitting empty frames', () => {
    const { events } = splitEvents('data: a\n\n   \n\ndata: b\n\n')
    expect(events).toEqual(['data: a', 'data: b'])
  })

  it('returns no events when nothing is complete yet', () => {
    const { events, rest } = splitEvents('data: incomp')
    expect(events).toEqual([])
    expect(rest).toBe('data: incomp')
  })
})

describe('dataPayload', () => {
  it('extracts the data field', () => {
    expect(dataPayload('data: {"a":1}')).toBe('{"a":1}')
  })

  it('ignores comment/heartbeat frames', () => {
    expect(dataPayload(': ping')).toBeNull()
  })

  it('ignores events with no data field', () => {
    expect(dataPayload('event: open\nid: 1')).toBeNull()
  })

  it('joins multi-line data fields with a newline, per the SSE spec', () => {
    expect(dataPayload('data: line one\ndata: line two')).toBe('line one\nline two')
  })

  it('strips only leading whitespace, preserving significant trailing spaces', () => {
    // A token can legitimately be " " or end in a space; trimming it corrupts output.
    expect(dataPayload('data:  hello ')).toBe(' hello ')
  })
})

describe('parseDelta', () => {
  it('parses content', () => {
    expect(parseDelta('{"choices":[{"delta":{"content":"hi"}}]}')).toEqual({
      content: 'hi',
      reasoning: '',
      finishReason: null
    })
  })

  it('parses reasoning content separately from visible content', () => {
    const d = parseDelta('{"choices":[{"delta":{"reasoning_content":"thinking"}}]}')
    expect(d).toEqual({ content: '', reasoning: 'thinking', finishReason: null })
  })

  it('surfaces finish_reason', () => {
    const d = parseDelta('{"choices":[{"delta":{},"finish_reason":"stop"}]}')
    expect(d?.finishReason).toBe('stop')
  })

  it('returns null for the DONE sentinel', () => {
    expect(parseDelta(DONE_SENTINEL)).toBeNull()
  })

  it('returns null when the frame carries no choices', () => {
    expect(parseDelta('{"choices":[]}')).toBeNull()
    expect(parseDelta('{}')).toBeNull()
  })

  it('treats explicit nulls as empty rather than propagating null into the transcript', () => {
    const d = parseDelta('{"choices":[{"delta":{"content":null}}]}')
    expect(d).toEqual({ content: '', reasoning: '', finishReason: null })
  })

  it('throws on malformed JSON so the caller can decide, rather than silently dropping', () => {
    expect(() => parseDelta('{not json')).toThrow()
  })
})

describe('consumeChunk', () => {
  it('parses a whole stream in one chunk', () => {
    const stream = contentFrame('Hello') + contentFrame(' world') + `data: ${DONE_SENTINEL}\n\n`
    const { deltas, done, rest, malformed } = consumeChunk('', stream)

    expect(deltas.map((d) => d.content)).toEqual(['Hello', ' world'])
    expect(done).toBe(true)
    expect(rest).toBe('')
    expect(malformed).toEqual([])
  })

  it('carries a split frame across chunk boundaries', () => {
    const whole = contentFrame('token')
    const cut = Math.floor(whole.length / 2)

    const first = consumeChunk('', whole.slice(0, cut))
    expect(first.deltas).toEqual([])

    const second = consumeChunk(first.rest, whole.slice(cut))
    expect(second.deltas.map((d) => d.content)).toEqual(['token'])
  })

  it('keeps good tokens from a chunk that also contains a malformed frame', () => {
    // The failure that motivated this: one bad frame used to throw and discard the
    // tokens that arrived alongside it, so the user lost visible output.
    const stream = contentFrame('kept') + 'data: {broken\n\n' + contentFrame('also kept')
    const { deltas, malformed } = consumeChunk('', stream)

    expect(deltas.map((d) => d.content)).toEqual(['kept', 'also kept'])
    expect(malformed).toEqual(['{broken'])
  })

  it('skips heartbeats without ending the stream', () => {
    const { deltas, done } = consumeChunk('', `: ping\n\n${contentFrame('a')}`)
    expect(deltas.map((d) => d.content)).toEqual(['a'])
    expect(done).toBe(false)
  })

  it('reports done even when the sentinel arrives alone in a later chunk', () => {
    const first = consumeChunk('', contentFrame('a'))
    expect(first.done).toBe(false)

    const second = consumeChunk(first.rest, `data: ${DONE_SENTINEL}\n\n`)
    expect(second.done).toBe(true)
    expect(second.deltas).toEqual([])
  })
})
