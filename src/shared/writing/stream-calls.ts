// A streamed rewrite on the desktop (its rewriteStart, rewriteRead and rewriteCancel ops), as the
// worker makes the calls, with the whole-version fallback for an older desktop. Pure apart from
// the link it is given, so it is tested with a fake bridge.

import type { RewriteReadResponse } from '@offgrid/writing'
import type { DesktopLink } from '../desktop/link'
import { DesktopRequestError } from '../desktop/link'
import type { RewriteCall, RewriteResult, WritingFailure } from './contracts'
import { rewrite, rewriteParams, writingFailure } from './desktop-calls'
import { warmingOf } from './improve'

type WritingLink = Pick<DesktopLink, 'writing'>

/** A streamed rewrite has started on the desktop, or the answer came whole (an older desktop). */
export type RewriteStart =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: true; readonly whole: RewriteResult }
  | { readonly ok: false; readonly reason: WritingFailure }

/** A desktop that does not know rewriteStart answers the op as a bad request. */
const NO_STREAMING = new Set(['bad-request', 'invalid', 'unknown_op', 'method_not_found'])

/**
 * Start one streamed version (the desktop's rewriteStart). On a desktop without streaming, the
 * whole version comes back from the plain rewrite op instead.
 */
export async function startRewrite(
  link: WritingLink,
  call: RewriteCall,
  surface?: string
): Promise<RewriteStart> {
  try {
    const reply = (await link.writing('rewriteStart', { ...rewriteParams(call, surface) })) as {
      id?: unknown
    } | null
    if (typeof reply?.id === 'string' && reply.id) {
      return { ok: true, id: reply.id }
    }
  } catch (error) {
    const code = error instanceof DesktopRequestError ? error.code : ''
    if (!NO_STREAMING.has(code)) {
      return { ok: false, reason: writingFailure(error) }
    }
  }
  return { ok: true, whole: await rewrite(link, call, surface) }
}

/** What a read of a streamed version gives: new text since `from` (all of it when done). */
export interface RewriteChunk {
  readonly text: string
  /** Pass as the next read's `from`. */
  readonly length: number
  readonly done: boolean
  /** The version is being redone (its shape changed): drop what was shown. */
  readonly reset: boolean
  /** How many times the desktop has restarted this version to keep its shape. */
  readonly restarts?: number
  /** The chat model is still starting: the text begins once it has. */
  readonly warming?: boolean
  readonly failure?: WritingFailure
}

/** One rewriteRead reply as a chunk; `from` stands when the reply has no length. */
export function chunkOf(raw: unknown, from: number): RewriteChunk {
  // The desktop's RewriteReadResponse, checked field by field: it crosses the bridge as JSON.
  // `reset` is the earlier name for a restart, still read from a desktop that sends it.
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as {
    [K in keyof RewriteReadResponse | 'reset']?: unknown
  }
  const failure =
    typeof r.error === 'string' && r.error
      ? writingFailure(new DesktopRequestError(r.error))
      : undefined
  return {
    text: typeof r.text === 'string' ? r.text : '',
    length: typeof r.length === 'number' ? r.length : from,
    done: r.done === true || failure !== undefined,
    reset: r.reset === true,
    ...(typeof r.restarts === 'number' ? { restarts: r.restarts } : {}),
    ...(r.warming === true ? { warming: true } : {}),
    ...(failure ? { failure } : {})
  }
}

export async function readRewrite(
  link: WritingLink,
  id: string,
  from: number
): Promise<RewriteChunk> {
  try {
    return chunkOf(await link.writing('rewriteRead', { id, ...(from ? { from } : {}) }), from)
  } catch (error) {
    return { text: '', length: from, done: true, reset: false, failure: writingFailure(error) }
  }
}

/** Stop a streamed version: the picker closed or the person typed. */
export async function cancelRewrite(link: WritingLink, id: string): Promise<void> {
  await link.writing('rewriteCancel', { id }).catch(() => undefined)
}

/**
 * Ask the desktop to start the chat model now (its warm op, or status on an older desktop), and
 * whether it is still warming. `poll`: only ask, never start.
 */
export async function warmModel(link: WritingLink, poll: boolean): Promise<boolean> {
  if (!poll) {
    try {
      return warmingOf(await link.writing('warm', {}))
    } catch {
      // An older desktop has no warm op: its status still says whether the model is starting.
    }
  }
  return warmingOf(await link.writing('status', {}).catch(() => null))
}
