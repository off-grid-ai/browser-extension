// Scribe's page wiring that needs no controller state: measuring the drawn issues, following
// the pointer and focus, and the tone fallback. A shell, behaviour-tested.

import { readTone, type ToneReading } from '@offgrid/writing'
import type { ToneResult } from '@shared/writing/contracts'
import { badgeRect, hits, clipRect, type Rect } from '@shared/writing/geometry'
import { chipRect } from '@shared/writing/paragraph'
import type { ImproveChipProps } from '@offgrid/operator-ui/scribe'
import { askWorker, type ScribeContext } from './scribe-context'
import type { ScribeActions } from './scribe-actions'
import type { ViewModel } from './scribe-view'

const HOVER_MS = 250
/** Below this the instant tone reading is a guess: the desktop's model reads it instead. */
const SURE_TONE = 0.6

export const fieldBox = (el: HTMLElement): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/** Underlines for what was drawn, kept inside the field's box. */
export function underlines(c: ScribeContext, box: Rect) {
  // The ui-library's underline is a box over the word (already clipped to the field) with its
  // line along the box's bottom edge.
  return c.drawn.flatMap(({ issue, rects }) =>
    rects
      .filter((r) => r.width > 0 && r.top + r.height <= box.top + box.height)
      .map((rect) => ({
        id: issue.id,
        rect,
        category: issue.category,
        // The ui-library marks the word under the pointer and the one whose card is open.
        hover: c.hoverId === issue.id,
        active: c.card?.key === `issue:${issue.id}`
      }))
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
      if (!c?.drawn.length) {
        return
      }
      const on = c.drawn.find((d) => hits(d.rects, { x: e.clientX, y: e.clientY }))
      const hoverId = on?.issue.id ?? null
      if (hoverId !== c.hoverId) {
        c.hoverId = hoverId
        c.draw()
      }
      if (on && !c.card) {
        hoverTimer = window.setTimeout(() => actions()?.openIssue(on.issue), HOVER_MS)
      }
    },
    { capture: true, passive: true }
  )
}

/** The desktop model's tone, with the text it read. */
export interface ModelTone {
  readonly text: string
  readonly tone: ToneReading
}

const sureTone = (tone: ToneReading | null): boolean =>
  tone !== null && tone.confidence >= SURE_TONE

/** The model's tone of `text` when the instant reading is unsure; null when it is sure or none came. */
export async function askTone(text: string): Promise<ModelTone | null> {
  if (sureTone(readTone(text) ?? null)) {
    return null
  }
  const res = await askWorker<ToneResult>({ type: 'scribe.tone', text })
  return res?.ok && res.tone ? { text, tone: res.tone } : null
}

/** The instant reading, or the model's while the instant one is unsure and its text still there. */
export function toneFor(text: string, model: ModelTone | null): ToneReading | null {
  const instant = readTone(text) ?? null
  return !sureTone(instant) && model && text.startsWith(model.text) ? model.tone : instant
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

/** Where the Improve chip sits now, for the paragraph it offers; null when out of view. */
function chipModel(
  c: ScribeContext,
  box: Rect,
  near: { badge: Rect | null; props: ImproveChipProps | null }
): { at: Rect; props: ImproveChipProps } | null {
  if (!c.chip || !c.field || !near.props) {
    return null
  }
  const lines = (c.field.rects([[c.chip.paragraph.start, c.chip.paragraph.end]])[0] ?? [])
    .map((r) => clipRect(r, box))
    .filter((r): r is Rect => r !== null)
  const at = chipRect(lines, box, near.badge)
  return at ? { at, props: near.props } : null
}

/** The selection chip, with no card open. */
function selectionModel(c: ScribeContext, actions: ScribeActions | null): ViewModel['selection'] {
  const at = c.card ? null : (actions?.selected.at() ?? null)
  const props = at ? (actions?.selected.props() ?? null) : null
  return at && props ? { at, props } : null
}

/** What the view draws for the box as it is now: badge, open card and chip. */
export function viewFor(c: ScribeContext, box: Rect, actions: ScribeActions | null): ViewModel {
  const at = badgeRect(box)
  const props = actions?.badgeProps() ?? null
  const anchor = c.card?.anchor() ?? null
  // The chip steps aside while its versions are open under the paragraph.
  const versionsOpen = c.card?.key.startsWith('rewrite:') ?? false
  const selection = selectionModel(c, actions)
  return {
    badge: at && props ? { at, props } : null,
    card: c.card && anchor ? { at: anchor, key: c.card.key, body: c.card.body() } : null,
    chip:
      versionsOpen || selection
        ? null
        : chipModel(c, box, { badge: at, props: actions?.chip.chipProps() ?? null }),
    selection
  }
}
