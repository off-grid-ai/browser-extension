// Scribe in the page: underlines as the person types, a badge with the count and tone, a card on
// hover or click. A shell (excluded from coverage): which fields, the checks, the offsets and the
// geometry are shared/writing and `@offgrid/writing`; this file only wires page events to them.
//
// What keeps it safe and quiet:
//   - Rules and spelling run here, with no network per keystroke. Only finished sentences go to
//     the worker for the grammar model, and only to the paired desktop. Text is never logged.
//   - Nothing runs during IME composition, and nothing in password, card, one-time-code or code
//     editor fields (shared/writing/fields.ts).
//   - The UI is a closed shadow root that takes no pointer events except on the badge and card.

import { readTone } from '@offgrid/writing'
import { isCanvasEditor, scribeField } from '@shared/writing/fields'
import { badgeRect, clipRect, hits, underlineRect, type Rect } from '@shared/writing/geometry'
import { isLive, mergeIssues, stillValid, type Issue } from '@shared/writing/issue'
import type { GrammarResult, ScribeState, ToneResult } from '@shared/writing/contracts'
import { MAX_WRITING_CHARS } from '@shared/writing/contracts'
import type { ApplyResult, FieldChange } from '@shared/writing/panel-contracts'
import { GRAMMAR_PAUSE_MS, grammarDue, LOCAL_PAUSE_MS } from '@shared/writing/schedule'
import { adapterFor } from './scribe-fields'
import { createScribeView } from './scribe-view'
import { createScribeActions, type ScribeActions } from './scribe-actions'
import { askWorker, ignoreKey, ignoreOnce, type ScribeContext } from './scribe-context'

const STATE_MS = 30_000
const HOVER_MS = 250
/** Below this the instant tone reading is a guess: the desktop's model reads it instead. */
const SURE_TONE = 0.6

/** The running Scribe's actions, for a fix the side panel sends back (content/index.ts). */
let running: ScribeActions | null = null

export function applyScribeChange(change: FieldChange): ApplyResult {
  return running?.applyFromPanel(change) ?? { ok: false, reason: 'gone' }
}

const fieldBox = (el: HTMLElement): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/** Underlines for what was drawn, kept inside the field's box. */
function underlines(c: ScribeContext, box: Rect) {
  return c.drawn.flatMap(({ issue, rects }) =>
    rects
      .map((r) => underlineRect(r, box))
      .filter((r): r is Rect => r !== null)
      .map((rect) => ({ rect, category: issue.category }))
  )
}

/** Measure where each issue is drawn now. */
function measure(c: ScribeContext, box: Rect): void {
  const field = c.field
  const rects =
    field && c.issues.length ? field.rects(c.issues.map((i) => [i.start, i.end] as const)) : []
  c.drawn = c.issues.map((issue, i) => ({
    issue,
    rects: (rects[i] ?? []).map((r) => clipRect(r, box)).filter((r): r is Rect => r !== null)
  }))
}

/** A click on a flagged word opens its card; so does resting the pointer on one. */
function followPointer(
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
async function askTone(c: ScribeContext, text: string): Promise<void> {
  if (c.tone && c.tone.confidence >= SURE_TONE) {
    return
  }
  const res = await askWorker<ToneResult>({ type: 'scribe.tone', text })
  c.tone = res?.ok && res.tone ? res.tone : c.tone
}

export function startScribe(): void {
  // Google Docs draws text on a canvas: rewrite from the right-click menu and the panel only.
  if (isCanvasEditor(location.href)) {
    return
  }
  let ctx: ScribeContext | null = null
  let actions: ScribeActions | null = null
  let stateAt = 0
  let composing = false
  let localTimer = 0
  let grammarTimer = 0
  let frame = 0
  let lastSent = ''

  let checking = 0

  /** Rules and spelling from the worker's checker, merged with the grammar model's marks. */
  const check = async () => {
    const c = ctx
    if (!c?.field || c.state?.state !== 'on') {
      if (c) {
        c.issues = []
        c.draw()
      }
      return
    }
    const field = c.field
    const text = field.text().slice(0, MAX_WRITING_CHARS)
    const mine = ++checking
    const local = text.trim() ? await askWorker<Issue[]>({ type: 'scribe.check', text }) : []
    // A newer keystroke's check, or another box, wins: these marks are for text that is gone.
    if (
      mine !== checking ||
      c.field !== field ||
      field.text().slice(0, MAX_WRITING_CHARS) !== text
    ) {
      return
    }
    c.grammar = c.grammar.filter((g) => stillValid(text, g.issue, g.flagged))
    c.issues = mergeIssues(
      local ?? [],
      c.grammar.map((g) => g.issue)
    ).filter((i) => {
      const word = text.slice(i.start, i.end)
      return isLive(i) && !c.ignored.has(ignoreKey(i, word)) && !c.ignored.has(ignoreOnce(i, word))
    })
    const tone = readTone(text)
    c.tone = tone ?? null
    c.draw()
  }

  /** The grammar model on finished sentences, then the tone. */
  const askDesktop = async () => {
    const c = ctx
    const due = c?.field && c.state?.state === 'on' ? grammarDue(c.field.text(), lastSent) : null
    if (!c || !due) {
      return
    }
    lastSent = due
    const res = await askWorker<GrammarResult>({ type: 'scribe.grammar', text: due })
    c.modelLoading = res?.ok === false && res.reason === 'grammar_downloading'
    if (res?.ok) {
      c.grammar = res.issues.map((issue) => ({ issue, flagged: due.slice(issue.start, issue.end) }))
    }
    await askTone(c, due)
    void check()
  }

  const schedule = () => {
    window.clearTimeout(localTimer)
    window.clearTimeout(grammarTimer)
    localTimer = window.setTimeout(() => void check(), LOCAL_PAUSE_MS)
    grammarTimer = window.setTimeout(() => void askDesktop(), GRAMMAR_PAUSE_MS)
  }

  /** Underlines, badge and the open card for the field as drawn now. Runs in an animation frame. */
  const paint = () => {
    frame = 0
    const c = ctx
    if (!c) {
      return
    }
    const live = c.field?.el.isConnected ? c.field : null
    const box = live ? fieldBox(live.el) : null
    if (!box) {
      c.view.underline([])
      c.view.render({ badge: null, card: null })
      return
    }
    measure(c, box)
    c.view.underline(underlines(c, box))
    const at = badgeRect(box)
    const props = actions?.badgeProps() ?? null
    const anchor = c.card?.anchor() ?? null
    c.view.render({
      badge: at && props ? { at, props } : null,
      card: c.card && anchor ? { at: anchor, key: c.card.key, body: c.card.body() } : null
    })
  }

  const draw = () => {
    if (!frame) {
      frame = window.requestAnimationFrame(paint)
    }
  }

  const loadState = async (c: ScribeContext) => {
    if (Date.now() - stateAt < STATE_MS && c.state) {
      return
    }
    stateAt = Date.now()
    c.state = await askWorker<ScribeState>({ type: 'scribe.state' })
  }

  const resize = new ResizeObserver(() => draw())
  const edits = new MutationObserver(() => {
    if (!composing) {
      schedule()
    }
    draw()
  })

  const context = (): ScribeContext => {
    if (ctx) {
      return ctx
    }
    ctx = {
      field: null,
      lastField: null,
      view: createScribeView(),
      state: null,
      issues: [],
      grammar: [],
      ignored: new Set(),
      drawn: [],
      tone: null,
      modelLoading: false,
      card: null,
      refresh: () => {
        // Back on after "Not on this site": ask the worker again before checking.
        if (ctx && !ctx.state) {
          stateAt = 0
          void loadState(ctx).then(check)
          return
        }
        void check()
      },
      draw
    }
    actions = createScribeActions(ctx)
    running = actions
    return ctx
  }

  const detach = () => {
    if (!ctx?.field) {
      return
    }
    resize.disconnect()
    edits.disconnect()
    ctx.field = null
    ctx.issues = []
    ctx.card = null
    draw()
  }

  const attach = async (target: EventTarget | null) => {
    const found = scribeField(target as Element | null)
    if (!found || ctx?.field?.el === found.el) {
      return
    }
    const c = context()
    detach()
    c.field = adapterFor(found.el, found.kind, () => c.view.mirrorHost())
    c.lastField = c.field
    c.grammar = []
    lastSent = ''
    resize.observe(found.el)
    if (found.kind === 'rich') {
      edits.observe(found.el, { childList: true, subtree: true, characterData: true })
    }
    await loadState(c)
    void check()
    void askDesktop()
  }

  const inField = (target: EventTarget | null) => Boolean(ctx?.field?.el.contains(target as Node))

  document.addEventListener(
    'focusin',
    (e) => {
      if (!ctx?.view.owns(e.target)) {
        void attach(e.target)
      }
    },
    true
  )
  document.addEventListener(
    'focusout',
    (e) => {
      const left = e.target
      window.setTimeout(() => {
        const now = document.activeElement
        const stays = !ctx?.field || ctx.view.owns(now) || ctx.field.el.contains(now)
        if (ctx?.field?.el === left && !stays) {
          detach()
        }
      }, 0)
    },
    true
  )
  document.addEventListener('compositionstart', () => (composing = true), true)
  document.addEventListener(
    'compositionend',
    () => {
      composing = false
      schedule()
    },
    true
  )
  document.addEventListener(
    'input',
    (e) => {
      if (inField(e.target) && !composing && ctx) {
        // Typing puts a word's card away; the badge's own cards stay.
        if (ctx.card?.key.startsWith('issue:')) {
          ctx.card = null
        }
        schedule()
        draw()
      }
    },
    true
  )
  document.addEventListener('keydown', (e) => actions?.onKey(e), true)
  followPointer(
    () => ctx,
    () => actions
  )
  window.addEventListener('scroll', draw, { capture: true, passive: true })
  window.addEventListener('resize', draw, { passive: true })

  // Injected after load (no all-sites access): the person may already be in a box.
  void attach(document.activeElement)
}
