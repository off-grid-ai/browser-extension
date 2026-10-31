// The note that opens Scribe's full review in the side panel: from "Review all" in the card
// (with the field to write fixes back into) or from the right-click menu on a selection (Google
// Docs and any page, with no field: the panel copies instead). Kept in storage.session, which
// content scripts cannot read. Pure.

import { MAX_WRITING_CHARS } from './contracts'

/** The page frame a fix goes back to. */
export interface FieldTarget {
  readonly tabId: number
  readonly frameId: number
}

export interface WritingRoute {
  readonly view: 'writing'
  readonly text: string
  /** Absent when the text came from a selection the extension cannot write into. */
  readonly target?: FieldTarget
  /** The box as light Markdown (a rich box): the panel shows it formatted and keeps it so. */
  readonly markdown?: string
  readonly at: number
}

export function writingRouteFor(
  text: string,
  now: number,
  from: { readonly target?: FieldTarget; readonly markdown?: string } = {}
): WritingRoute {
  return {
    view: 'writing',
    text: text.slice(0, MAX_WRITING_CHARS),
    ...(from.target ? { target: from.target } : {}),
    ...(from.markdown ? { markdown: from.markdown.slice(0, MAX_WRITING_CHARS) } : {}),
    at: now
  }
}

const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0

function readTarget(raw: unknown): FieldTarget | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined
  }
  const t = raw as Record<string, unknown>
  return isIndex(t.tabId) && isIndex(t.frameId) ? { tabId: t.tabId, frameId: t.frameId } : undefined
}

export function readWritingRoute(
  r: Record<string, unknown>,
  now: number,
  ttlMs: number
): WritingRoute | null {
  if (typeof r.text !== 'string' || !r.text || typeof r.at !== 'number') {
    return null
  }
  if (now - r.at > ttlMs || r.at > now) {
    return null
  }
  const target = readTarget(r.target)
  const markdown = typeof r.markdown === 'string' && r.markdown ? r.markdown : undefined
  return writingRouteFor(r.text, r.at, {
    ...(target ? { target } : {}),
    ...(markdown ? { markdown } : {})
  })
}
