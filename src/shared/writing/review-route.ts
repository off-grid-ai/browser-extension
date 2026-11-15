// The note that opens Scribe's Writing screen in the side panel: from "Review all" in the card
// (with the field to write fixes back into), or from "Rewrite with Off Grid AI" in the right-click
// menu (the selection in its box, with its span, rewritten at once; on a page or in Google Docs,
// with no box, the panel copies instead). Kept in storage.session, which content scripts cannot
// read. Pure.

import { MAX_WRITING_CHARS } from './contracts'
import type { Selected } from './selection'
import { writableAt, type FocusedField } from './focused'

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
  /** The text is this part of the field (a selection): results go back over it alone. */
  readonly span?: Selected
  /** "Rewrite": the panel starts a rewrite at once instead of a review. */
  readonly rewrite?: true
  readonly at: number
}

type RouteFrom = Pick<WritingRoute, 'target' | 'markdown' | 'span' | 'rewrite'>

export function writingRouteFor(text: string, now: number, from: RouteFrom = {}): WritingRoute {
  return {
    view: 'writing',
    text: text.slice(0, MAX_WRITING_CHARS),
    ...(from.target ? { target: from.target } : {}),
    ...(from.markdown ? { markdown: from.markdown.slice(0, MAX_WRITING_CHARS) } : {}),
    // A span only means something with a field to write into.
    ...(from.target && from.span ? { span: from.span } : {}),
    ...(from.rewrite ? { rewrite: true as const } : {}),
    at: now
  }
}

const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0

function readSpan(raw: unknown): Selected | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined
  }
  const s = raw as Record<string, unknown>
  return isIndex(s.start) && isIndex(s.end) && s.end > s.start
    ? { start: s.start, end: s.end }
    : undefined
}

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
  const span = readSpan(r.span)
  return writingRouteFor(r.text, r.at, {
    ...(target ? { target } : {}),
    ...(markdown ? { markdown } : {}),
    ...(span ? { span } : {}),
    ...(r.rewrite === true ? { rewrite: true } : {})
  })
}

/**
 * "Rewrite with Off Grid AI" on what the page reported: its box's selection (formatted, with its
 * span) when there is one, else the menu's own selection text, which has no box to go back to.
 */
export function rewriteRouteFor(
  read: FocusedField | null,
  menu: { readonly text: string | undefined; readonly at: FieldTarget; readonly now: number }
): WritingRoute | null {
  const { at, now } = menu
  if (read?.text.trim()) {
    return writingRouteFor(read.text, now, {
      ...writableAt(read, at),
      ...(read.markdown ? { markdown: read.markdown } : {}),
      rewrite: true
    })
  }
  return menu.text?.trim() ? writingRouteFor(menu.text, now, { rewrite: true }) : null
}
