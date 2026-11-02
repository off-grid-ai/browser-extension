// The worker, as Scribe's page sees it through webextension-polyfill: the in-memory browser
// (integration-tests/fixtures/browser/panel-browser.ts), whose runtime.sendMessage plays the
// desktop here with contract-shaped replies (shared/writing/contracts.ts, stream-calls.ts). A
// test file mocks webextension-polyfill to that browser.

import type { ScribeState, WritingFailure } from '@shared/writing/contracts'
import type { RewriteChunk, RewriteStart } from '@shared/writing/stream-calls'
import type { Issue } from '@shared/writing/issue'
import { panelBrowser } from '../../integration-tests/fixtures/browser/panel-browser'

export const worker = panelBrowser.worker

/** A version the desktop writes, piece by piece as the reads return it. */
export type Pieces = readonly string[]

export interface DeskScript {
  /** What the worker's checker flags in the box. */
  issues?: Issue[]
  state?: ScribeState
  /** Each rewriteStart, in turn: the pieces of a streamed version, or a refusal. */
  versions?: Array<Pieces | { fail: WritingFailure } | { whole: string } | { warming: Pieces }>
  /** scribe.warm: true while the chat model starts. */
  warming?: boolean
  /** scribe.modelToLoad. */
  model?: { id: string; name: string } | null
}

type Req = { type: string } & Record<string, unknown>

/** The worker, playing the desktop through `script`. Every request is in `worker.requests()`. */
export function playDesk(script: DeskScript): void {
  const desk = createDesk(script)
  const answers: Record<string, (req: Req) => unknown> = {
    'scribe.check': () => script.issues ?? [],
    'scribe.state': () => script.state ?? { state: 'on', allSites: true },
    'scribe.warm': () => script.warming ?? false,
    'scribe.modelToLoad': () => script.model ?? null,
    'scribe.rewriteStart': desk.start,
    'scribe.rewriteRead': desk.read
  }
  worker.answer = ((req: Req) => answers[req.type]?.(req) ?? null) as typeof worker.answer
}

/** The desktop's streamed rewrites: each rewriteStart takes the script's next version. */
function createDesk(script: DeskScript) {
  let starts = 0
  const streams = new Map<string, { pieces: Pieces; warming: boolean }>()
  const start = (): RewriteStart => {
    const next = script.versions?.[starts]
    const id = `v${starts++}`
    if (!next) {
      return { ok: false, reason: 'failed' }
    }
    if ('fail' in next) {
      return { ok: false, reason: next.fail }
    }
    if ('whole' in next) {
      return { ok: true, whole: { ok: true, options: [next.whole] } }
    }
    const warming = 'warming' in next
    streams.set(id, { pieces: warming ? next.warming : next, warming })
    return { ok: true, id }
  }
  /** Each read returns the next piece after `from`; the last one is done. */
  const read = (req: Req): RewriteChunk => {
    const s = streams.get(req.id as string)!
    const from = req.from as number
    // A warming model answers its first read with no words yet.
    if (s.warming) {
      s.warming = false
      return { text: '', length: 0, done: false, reset: false, warming: true }
    }
    let at = 0
    let i = 0
    while (at < from) {
      at += s.pieces[i++]!.length
    }
    const piece = s.pieces[i] ?? ''
    return {
      text: piece,
      length: from + piece.length,
      done: i >= s.pieces.length - 1,
      reset: false
    }
  }
  return { start, read }
}

/** The requests of one type the page sent the worker, in order. */
export const asked = (type: string) =>
  worker.requests().filter((r) => (r as { type: string }).type === type) as unknown as Req[]
