// The Improve chip: after a pause in typing, at the right edge of a paragraph worth rewriting
// (two sentences or 25 words), one tap or Alt+Enter rewrites that paragraph in place, with the
// versions under it. One chip at a time, only in boxes that hold paragraphs. With no model loaded
// it says so in one line with "Load model". A shell, excluded from coverage: the paragraph, its
// context, the chip's place and its states are shared/writing, all tested.

import type { ImproveChipProps } from '@offgrid/operator-ui/scribe'
import type { RewriteResult } from '@shared/writing/contracts'
import { improveChipState, type ModelChoice } from '@shared/writing/improve'
import { contextAround, paragraphAt } from '@shared/writing/paragraph'
import type { Rect } from '@shared/writing/geometry'
import { askWorker, type ScribeContext } from './scribe-context'
import type { RewriteTarget } from './scribe-rewrite'

/** Typing pauses this long before the chip shows. */
export const CHIP_PAUSE_MS = 1500

type RewriteSpan = (target: RewriteTarget, mode: 'improve') => void

/** A box that holds paragraphs: a textarea or a rich editor, never a one-line input. */
const holdsParagraphs = (ctx: ScribeContext) =>
  ctx.field !== null && (ctx.field.kind === 'rich' || ctx.field.el instanceof HTMLTextAreaElement)

/** While the model warms, its state is asked this often, for at most this many times. */
const WARM_POLL_MS = 2000
const WARM_POLLS = 60

export function createChip(ctx: ScribeContext, rewriteSpan: RewriteSpan) {
  let model: ModelChoice | null = null
  /** Fields the chat model was already warmed for. */
  const warmed = new WeakSet<HTMLElement>()

  /** The person pressed Improve and that rewrite is on its way (warming up or working). */
  let pressed = false

  /** A rewrite is on its way: the chip stays put. A warm-up alone does not hold it. */
  const busy = () =>
    pressed && (ctx.chip?.state.kind === 'working' || ctx.chip?.state.kind === 'warming')

  /** Typing paused: offer the paragraph under the caret, if it is worth one. */
  const onPause = () => {
    const field = ctx.field
    if (!field || ctx.state?.state !== 'on' || !holdsParagraphs(ctx) || busy()) {
      return
    }
    const paragraph = paragraphAt(field.text(), field.caret())
    ctx.chip = paragraph ? { paragraph, state: { kind: 'idle' }, expanded: false } : null
    ctx.draw()
    if (ctx.chip && !warmed.has(field.el)) {
      warmed.add(field.el)
      void warm(false, 0)
    }
  }

  /**
   * Start the chat model as the chip first shows for a field, and say Warming up while it starts.
   * Once per field; while it warms, ask again now and then, never on a keystroke.
   */
  const warm = async (poll: boolean, tries: number) => {
    const warming = await askWorker<boolean>({ type: 'scribe.warm', poll })
    // A press has its own warming and working states, from its reads.
    if (!pressed && (ctx.chip?.state.kind === 'idle' || ctx.chip?.state.kind === 'warming')) {
      ctx.chip = { ...ctx.chip, state: { kind: warming ? 'warming' : 'idle' } }
      ctx.draw()
    }
    if (warming && tries < WARM_POLLS) {
      window.setTimeout(() => void warm(true, tries + 1), WARM_POLL_MS)
    }
  }

  /** Typing again puts the chip away, unless a rewrite is on its way. */
  const hide = () => {
    if (ctx.chip && !busy()) {
      ctx.chip = null
    }
  }

  /** Under the paragraph's last line, as wide as the box. */
  const below = (): Rect | null => {
    const field = ctx.field
    const chip = ctx.chip
    if (!field || !chip) {
      return null
    }
    const lines = field.rects([[chip.paragraph.start, chip.paragraph.end]])[0] ?? []
    const last = lines.at(-1)
    const box = field.el.getBoundingClientRect()
    return last ? { left: box.left, top: last.top, width: box.width, height: last.height } : null
  }

  /** How the rewrite goes: warming while the model starts (the desktop holds the press), then working. */
  const onResult = (result: RewriteResult | 'working' | 'warming') => {
    if (!ctx.chip) {
      return
    }
    const noModel = typeof result === 'object' && !result.ok && result.reason === 'no_model'
    pressed = result === 'working' || result === 'warming'
    ctx.chip = { ...ctx.chip, state: improveChipState(result, model), expanded: noModel }
    if (ctx.chip.state.kind === 'no-model' && !model) {
      // Name the model Load model will load, once the desktop says which.
      void askWorker<ModelChoice | null>({ type: 'scribe.modelToLoad' }).then((pick) => {
        model = pick
        if (ctx.chip?.state.kind === 'no-model') {
          ctx.chip = { ...ctx.chip, state: improveChipState(result, model) }
          ctx.draw()
        }
      })
    }
    ctx.draw()
  }

  const improve = () => {
    pressed = true
    const field = ctx.field
    const chip = ctx.chip
    if (
      !field ||
      !chip ||
      field.text().slice(chip.paragraph.start, chip.paragraph.end) !== chip.paragraph.text
    ) {
      hide()
      ctx.draw()
      return
    }
    const target: RewriteTarget = {
      start: chip.paragraph.start,
      end: chip.paragraph.end,
      anchor: below,
      inline: true,
      context: contextAround(field.text(), chip.paragraph),
      onResult
    }
    rewriteSpan(target, 'improve')
  }

  const loadModel = () => {
    void askWorker({ type: 'scribe.loadModel', isTrusted: ctx.view.gesture() })
    if (ctx.chip) {
      ctx.chip = { ...ctx.chip, state: { kind: 'idle' }, expanded: false }
    }
    ctx.draw()
  }

  const chipProps = (): ImproveChipProps | null => {
    const chip = ctx.chip
    if (!chip) {
      return null
    }
    return {
      state: chip.state,
      onImprove: improve,
      onAction: loadModel,
      expanded: chip.expanded,
      onExpandedChange: (expanded) => {
        if (ctx.chip) {
          ctx.chip = { ...ctx.chip, expanded }
          ctx.draw()
        }
      }
    }
  }

  /** Alt+Enter in the box improves the paragraph the chip offers. True when it did. */
  const onKey = (e: KeyboardEvent): boolean => {
    const ours = e.altKey && e.key === 'Enter' && ctx.chip !== null
    if (!ours || !ctx.field?.el.contains(e.target as Node)) {
      return false
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    improve()
    return true
  }

  return { onPause, hide, improve, chipProps, onKey }
}

export type Chip = ReturnType<typeof createChip>
