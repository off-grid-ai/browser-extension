// The page's and panel's side of a streamed rewrite, against a fake worker and an instant clock.
import { describe, expect, it, vi } from 'vitest'
import { lostRead, nextText, streamRewrite, updateOf, type StreamUpdate } from './stream'

const now = (fn: () => void) => fn()

function worker(script: Record<string, unknown[]>) {
  const seen: Array<Record<string, unknown>> = []
  const send = vi.fn(async (request: Record<string, unknown>) => {
    seen.push(request)
    const queue = script[request.type as string] ?? []
    return queue.shift() ?? null
  })
  return { send, seen }
}

describe('streamRewrite', () => {
  it('shows the version as it grows, reading from the length shown, until done', async () => {
    const { send, seen } = worker({
      'scribe.rewriteStart': [{ ok: true, id: 'r1' }],
      'scribe.rewriteRead': [
        { text: 'The fix', length: 7, done: false, reset: false },
        { text: ' is live', length: 15, done: false, reset: false },
        { text: '.', length: 16, done: true, reset: false }
      ]
    })
    const updates: StreamUpdate[] = []
    const s = streamRewrite(
      { text: 'x', action: 'improve' },
      { send, prefix: 'scribe', later: now },
      (u) => updates.push(u)
    )
    await s.done
    expect(updates.map((u) => [u.text, u.done])).toEqual([
      ['The fix', false],
      ['The fix is live', false],
      ['The fix is live.', true]
    ])
    expect(seen.filter((r) => r.type === 'scribe.rewriteRead').map((r) => r.from)).toEqual([
      0, 7, 15
    ])
  })

  it('clears what was shown on a reset', () => {
    expect(nextText('old text', { text: 'New', length: 3, done: false, reset: true })).toBe('New')
    expect(nextText('A', { text: 'B', length: 2, done: false, reset: false })).toBe('AB')
  })

  it('appends the last read: it is the tail since from, not the whole version', () => {
    // The real desktop's last read of "...review it Friday." was "." alone, and the version
    // showed only ".".
    expect(
      nextText('We review it Friday', { text: '.', length: 20, done: true, reset: false })
    ).toBe('We review it Friday.')
  })

  it('takes a whole version from a desktop without streaming', async () => {
    const { send } = worker({
      'writing.rewriteStart': [{ ok: true, whole: { ok: true, options: ['Whole'] } }]
    })
    const updates: StreamUpdate[] = []
    await streamRewrite(
      { text: 'x', action: 'improve' },
      { send, prefix: 'writing', later: now },
      (u) => updates.push(u)
    ).done
    expect(updates).toEqual([{ text: 'Whole', done: true }])
  })

  it('reports no model, a failed read, and an unreachable worker', async () => {
    const noModel: StreamUpdate[] = []
    await streamRewrite(
      { text: 'x', action: 'improve' },
      {
        send: worker({ 'scribe.rewriteStart': [{ ok: false, reason: 'no_model' }] }).send,
        prefix: 'scribe',
        later: now
      },
      (u) => noModel.push(u)
    ).done
    expect(noModel).toEqual([{ text: '', done: true, failure: 'no_model' }])

    const broke: StreamUpdate[] = []
    await streamRewrite(
      { text: 'x', action: 'improve' },
      {
        send: worker({ 'scribe.rewriteStart': [{ ok: true, id: 'r' }] }).send,
        prefix: 'scribe',
        later: now
      },
      (u) => broke.push(u)
    ).done
    expect(broke.at(-1)).toEqual({ text: '', done: true, failure: 'failed' })

    const away: StreamUpdate[] = []
    await streamRewrite(
      { text: 'x', action: 'improve' },
      { send: worker({}).send, prefix: 'scribe', later: now },
      (u) => away.push(u)
    ).done
    expect(away).toEqual([{ text: '', done: true, failure: 'failed' }])
  })

  it('stops reading and cancels on the desktop when the picker closes', async () => {
    let release = () => undefined as void
    const { send, seen } = worker({
      'scribe.rewriteStart': [{ ok: true, id: 'r1' }],
      'scribe.rewriteRead': [{ text: 'Part', length: 4, done: false, reset: false }]
    })
    const updates: StreamUpdate[] = []
    const s = streamRewrite(
      { text: 'x', action: 'improve' },
      { send, prefix: 'scribe', later: (fn) => (release = fn) },
      (u) => updates.push(u)
    )
    await vi.waitFor(() => expect(updates).toHaveLength(1))
    s.cancel()
    release()
    await s.done
    expect(seen.map((r) => r.type)).toContain('scribe.rewriteCancel')
    expect(updates).toHaveLength(1)
  })
})

describe('a restart to keep the shape', () => {
  it('drops the preview and reads again from 0 when the restarts counter moves', async () => {
    const { send, seen } = worker({
      'scribe.rewriteStart': [{ ok: true, id: 'r1' }],
      'scribe.rewriteRead': [
        { text: 'Flat para', length: 9, done: false, reset: false, restarts: 0 },
        { text: ' more', length: 14, done: false, reset: false, restarts: 1 },
        { text: '- One', length: 5, done: false, reset: false, restarts: 1 },
        { text: '\n- Two', length: 11, done: true, reset: false, restarts: 1 }
      ]
    })
    const updates: StreamUpdate[] = []
    await streamRewrite(
      { text: 'x', action: 'structure' },
      { send, prefix: 'scribe', later: now },
      (u) => updates.push(u)
    ).done
    expect(updates.map((u) => u.text)).toEqual(['Flat para', '', '- One', '- One\n- Two'])
    expect(seen.filter((r) => r.type === 'scribe.rewriteRead').map((r) => r.from)).toEqual([
      0, 9, 0, 5
    ])
  })
})

describe('warming up', () => {
  it('says the model is still starting until the first words land', async () => {
    const { send } = worker({
      'scribe.rewriteStart': [{ ok: true, id: 'r1' }],
      'scribe.rewriteRead': [
        { text: '', length: 0, done: false, reset: false, warming: true },
        { text: 'Hi', length: 2, done: false, reset: false },
        { text: ' there.', length: 9, done: true, reset: false }
      ]
    })
    const updates: StreamUpdate[] = []
    await streamRewrite(
      { text: 'x', action: 'improve' },
      { send, prefix: 'scribe', later: now },
      (u) => updates.push(u)
    ).done
    expect(updates.map((u) => [u.text, u.warming === true])).toEqual([
      ['', true],
      ['Hi', false],
      ['Hi there.', false]
    ])
  })
})

describe('one read as an update', () => {
  const read = { text: 'b', length: 2, done: false, reset: false }

  it('shows the text so far and only the flags the read sets', () => {
    expect(updateOf('ab', read)).toEqual({ text: 'ab', done: false })
    expect(updateOf('', { ...read, warming: true })).toEqual({
      text: '',
      done: false,
      warming: true
    })
    expect(updateOf('ab', { ...read, done: true, failure: 'no_model' })).toEqual({
      text: 'ab',
      done: true,
      failure: 'no_model'
    })
  })

  it('ends a version the worker could not read, failed, where it stood', () => {
    expect(lostRead(7)).toEqual({
      text: '',
      length: 7,
      done: true,
      reset: false,
      failure: 'failed'
    })
  })
})
