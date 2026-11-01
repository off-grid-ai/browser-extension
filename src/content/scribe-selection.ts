// The selection chip: select text in a box Scribe checks and "Rewrite" sits by the selection's end.
// One press (or Alt+Shift+R) opens the picker on the selection, rewriting it at once; Replace is
// one undoable edit. It waits for the drag to end, steps aside while a picker is open, and Esc puts
// it away until the selection changes. A shell, excluded from coverage: which selections count and
// where the chip sits are shared/writing/selection.ts, tested.

import type { SelectionChipProps } from '@offgrid/operator-ui/scribe'
import { IMPROVE, type RewriteParts } from '@shared/writing/contracts'
import type { Rect } from '@shared/writing/geometry'
import { selectionChipRect, selectionWorth, type Selected } from '@shared/writing/selection'
import type { ScribeContext } from './scribe-context'
import type { RewriteTarget } from './scribe-rewrite'

/** The selection settles this long before the chip shows: no flicker while extending it. */
const SETTLE_MS = 200

const SHORTCUT = { shown: '⌥⇧R', keys: 'Alt+Shift+R' } as const

type RewriteSpan = (target: RewriteTarget, parts: RewriteParts) => void

export function createSelectionChip(ctx: ScribeContext, rewriteSpan: RewriteSpan) {
  let timer = 0
  let dragging = false
  /** Esc on this selection: no chip until it changes. */
  let dismissed: string | null = null

  const key = (s: Selected) => `${s.start}:${s.end}`

  /** Where the selection is drawn now, line by line. */
  const lines = (s: Selected): Rect[] => ctx.field?.rects([[s.start, s.end]])[0] ?? []

  const read = () => {
    const field = ctx.field
    const next =
      field && ctx.state?.state === 'on' && !dragging
        ? selectionWorth(field.text(), field.selection())
        : null
    const shown = next && dismissed !== key(next) ? next : null
    if (shown?.start !== ctx.selection?.start || shown?.end !== ctx.selection?.end) {
      ctx.selection = shown
      ctx.draw()
    }
  }

  const onChange = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(read, SETTLE_MS)
  }

  document.addEventListener('selectionchange', onChange)
  // A drag shows the chip once it ends, not on every pixel of it.
  document.addEventListener('pointerdown', () => (dragging = true), true)
  document.addEventListener(
    'pointerup',
    () => {
      dragging = false
      onChange()
    },
    true
  )

  const open = () => {
    const s = ctx.selection
    if (!s) {
      return
    }
    ctx.selection = null
    dismissed = key(s)
    const anchor = () => lines(s).at(-1) ?? null
    rewriteSpan({ start: s.start, end: s.end, anchor, focus: true }, IMPROVE)
  }

  /** Where the chip sits now, or null when there is none or the selection is out of view. */
  const at = (): Rect | null => {
    const s = ctx.selection
    return s ? selectionChipRect(lines(s), { width: innerWidth, height: innerHeight }) : null
  }

  const props = (): SelectionChipProps | null => {
    const s = ctx.selection
    const last = s ? lines(s).at(-1) : null
    if (!s || !last) {
      return null
    }
    return {
      onOpen: open,
      onDismiss: () => {
        dismissed = key(s)
        ctx.selection = null
        ctx.draw()
      },
      shortcut: SHORTCUT.shown,
      keyShortcuts: SHORTCUT.keys,
      anchor: { x: last.left + last.width, y: last.top + last.height / 2 }
    }
  }

  /** Alt+Shift+R in the box opens the picker on the selection. True when it did. */
  const onKey = (e: KeyboardEvent): boolean => {
    const ours = e.altKey && e.shiftKey && e.code === 'KeyR' && ctx.selection !== null
    if (!ours || !ctx.field?.el.contains(e.target as Node)) {
      return false
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    open()
    return true
  }

  return { at, props, onKey, open }
}

export type SelectionChip = ReturnType<typeof createSelectionChip>
