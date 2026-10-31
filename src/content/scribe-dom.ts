// Scribe's page wiring that needs no controller state: measuring the drawn issues, following
// the pointer and focus, and the tone fallback. A shell, excluded from coverage.

import type { ToneResult } from '@shared/writing/contracts'
import { hits, underlineRect, clipRect, type Rect } from '@shared/writing/geometry'
import { askWorker, type ScribeContext } from './scribe-context'
import type { ScribeActions } from './scribe-actions'

const HOVER_MS = 250
/** Below this the instant tone reading is a guess: the desktop's model reads it instead. */
const SURE_TONE = 0.6

export const fieldBox = (el: HTMLElement): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/** Underlines for what was drawn, kept inside the field's box. */
export function underlines(c: ScribeContext, box: Rect) {
  return c.drawn.flatMap(({ issue, rects }) =>
    rects
      .map((r) => underlineRect(r, box))
      .filter((r): r is Rect => r !== null)
      .map((rect) => ({ rect, category: issue.category }))
  )
}

/** Measure where each issue is drawn now. */
export function measure(c: ScribeContext, box: Rect): void {
  const field = c.field
  const rects =
    field && c.issues.length ? field.rects(c.issues.map((i) => [i.start, i.end] as const)) : []
  c.drawn = c.issues.map((issue, i) => ({
    issue,
    rects: (rects[i] ?? []).map((r) => clipRect(r, box)).filter((r): r is Rect => r !== null)
  }))
}

/** A click on a flagged word opens its card; so does resting the pointer on one. */
export function followPointer(
  context: () => ScribeContext | null,
  actions: () => ScribeActions | null
): void {
  let hoverTimer = 0
  document.addEventListener(
    'mouseup',
    (e) => {
      if (context()?.field?.el.contains(e.target as Node)) {
        window.setTimeout(() => actions()?.openAtCaret(), 0)
      }
    },
    true
  )
  document.addEventListener(
    'mousemove',
    (e) => {
      window.clearTimeout(hoverTimer)
      const c = context()
      if (!c?.drawn.length || c.card) {
        return
      }
      const on = c.drawn.find((d) => hits(d.rects, { x: e.clientX, y: e.clientY }))
      if (on) {
        hoverTimer = window.setTimeout(() => actions()?.openIssue(on.issue), HOVER_MS)
      }
    },
    { capture: true, passive: true }
  )
}

/** The model's tone when the instant reading is unsure; the instant one stays otherwise. */
export async function askTone(c: ScribeContext, text: string): Promise<void> {
  if (c.tone && c.tone.confidence >= SURE_TONE) {
    return
  }
  const res = await askWorker<ToneResult>({ type: 'scribe.tone', text })
  c.tone = res?.ok && res.tone ? res.tone : c.tone
}

/** Attach on focus into a box; let the controller decide on focus leaving. */
export function followFocus(on: {
  attach(target: EventTarget | null): void
  leaves(left: EventTarget | null, now: Element | null): void
  ours(target: EventTarget | null): boolean
}): void {
  document.addEventListener(
    'focusin',
    (e) => {
      if (!on.ours(e.target)) {
        on.attach(e.target)
      }
    },
    true
  )
  document.addEventListener(
    'focusout',
    (e) => {
      const left = e.target
      window.setTimeout(() => on.leaves(left, document.activeElement), 0)
    },
    true
  )
}
