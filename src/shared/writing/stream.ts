// The page's and the panel's side of a streamed rewrite: start it through the worker, read it
// every ~100 ms, show each piece as it lands, and stop when it is done, cancelled or failed. A
// reset from the desktop clears the version shown. Pure apart from the `send` it is given (the
// worker), so it is tested with a fake worker and a fake clock.

import type { RewriteCall, RewriteResult, WritingFailure } from './contracts'
import type { RewriteChunk, RewriteStart } from './stream-calls'

export const READ_EVERY_MS = 100

/** The worker requests a stream uses; `prefix` is the page's ('scribe') or the panel's ('writing'). */
export type StreamSend = (request: Record<string, unknown>) => Promise<unknown>

export interface StreamUpdate {
  /** The version so far, or whole once done. */
  readonly text: string
  readonly done: boolean
  readonly failure?: WritingFailure
  /** The chat model is still starting; the version begins once it has. */
  readonly warming?: boolean
}

export interface StreamDeps {
  readonly send: StreamSend
  readonly prefix: 'scribe' | 'writing'
  /** setTimeout, injectable for tests. */
  readonly later?: (fn: () => void, ms: number) => unknown
}

/** A restart since the last read: the counter moved. The first read only sets it. */
export function restartedSince(last: number | undefined, chunk: RewriteChunk): boolean {
  return (
    last !== undefined && chunk.restarts !== undefined && chunk.restarts !== last && !chunk.done
  )
}

/**
 * Apply one read to the text shown so far. Every read, the last one too, is the text since
 * `from` (shared's RewriteReadResponse), so it appends; only a reset starts over.
 */
export function nextText(shown: string, chunk: RewriteChunk): string {
  return (chunk.reset ? '' : shown) + chunk.text
}

/** A read the worker could not answer: the version ends there, failed. */
export function lostRead(from: number): RewriteChunk {
  return { text: '', length: from, done: true, reset: false, failure: 'failed' }
}

/** What one read shows: the text so far, and a failure or warming-up when the read says so. */
export function updateOf(shown: string, read: RewriteChunk): StreamUpdate {
  return {
    text: shown,
    done: read.done,
    ...(read.failure ? { failure: read.failure } : {}),
    ...(read.warming ? { warming: true } : {})
  }
}

/** Stream one version; `onUpdate` sees it grow. Resolves when done. `cancel()` stops it. */
export function streamRewrite(
  call: RewriteCall,
  deps: StreamDeps,
  onUpdate: (u: StreamUpdate) => void
): { cancel(): void; done: Promise<void> } {
  const later = deps.later ?? ((fn, ms) => setTimeout(fn, ms))
  let cancelled = false
  let id: string | null = null
  const ask = (type: string, body: Record<string, unknown>) =>
    deps.send({ type: `${deps.prefix}.${type}`, ...body })

  const whole = (result: RewriteResult) =>
    onUpdate(
      result.ok
        ? { text: result.options[0] ?? '', done: true }
        : { text: '', done: true, failure: result.reason }
    )

  const done = (async () => {
    const start = (await ask('rewriteStart', { ...call })) as RewriteStart | null
    if (cancelled) {
      return
    }
    if (!start || !start.ok) {
      onUpdate({ text: '', done: true, failure: start?.ok === false ? start.reason : 'failed' })
      return
    }
    if ('whole' in start) {
      whole(start.whole)
      return
    }
    id = start.id
    let shown = ''
    let from = 0
    let restarts: number | undefined
    for (;;) {
      const chunk = (await ask('rewriteRead', { id, from })) as RewriteChunk | null
      if (cancelled) {
        return
      }
      const read = chunk ?? lostRead(from)
      // The desktop restarted the version to keep its shape: drop the preview, read from 0.
      if (restartedSince(restarts, read)) {
        restarts = read.restarts
        shown = ''
        from = 0
        onUpdate({ text: '', done: false })
        continue
      }
      restarts = read.restarts ?? restarts
      shown = nextText(shown, read)
      from = read.length
      onUpdate(updateOf(shown, read))
      if (read.done) {
        return
      }
      await new Promise((resolve) => later(resolve as () => void, READ_EVERY_MS))
    }
  })()

  return {
    done,
    cancel() {
      cancelled = true
      if (id) {
        void ask('rewriteCancel', { id })
      }
    }
  }
}
