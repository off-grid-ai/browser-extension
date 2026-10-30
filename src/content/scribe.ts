// Scribe in the page: underlines as the person types, a badge with the count, a card on hover or
// click. A shell (excluded from coverage): which fields, the checks, the offsets and the
// geometry are shared/writing, all tested; this file only wires page events to them.
//
// What keeps it safe and quiet:
//   - Rules and spelling run here, with no network per keystroke. Only finished sentences go to
//     the worker for the grammar model, and only to the paired desktop. Text is never logged.
//   - Nothing runs during IME composition, and nothing in password, card, one-time-code or code
//     editor fields (shared/writing/fields.ts).
//   - The UI is a closed shadow root that takes no pointer events except on the badge and card.

import { awayLine, SCRIBE_COPY } from '@shared/writing/copy'
import { standInEngine, type WritingEngine } from '@shared/writing/engine'
import { isCanvasEditor, scribeField } from '@shared/writing/fields'
import { badgeRect, clipRect, hits, underlineRect, type Rect } from '@shared/writing/geometry'
import { isLive, mergeIssues, stillValid } from '@shared/writing/issue'
import { MAX_WRITING_CHARS, type GrammarResult, type ScribeState } from '@shared/writing/contracts'
import { GRAMMAR_PAUSE_MS, grammarDue, LOCAL_PAUSE_MS } from '@shared/writing/schedule'
import { adapterFor } from './scribe-fields'
import { createScribeView } from './scribe-view'
import { createScribeActions, type ScribeActions } from './scribe-actions'
import { askWorker, ignoreKey, type ScribeContext } from './scribe-context'
import type { ApplyResult, FieldChange } from '@shared/writing/panel-contracts'

const STATE_MS = 30_000
const HOVER_MS = 250
/** Wide enough to spell out "Open Off Grid to check writing" in the badge. */
const AWAY_TEXT_WIDTH = 360

/** The running Scribe's actions, for a fix the side panel sends back (content/index.ts). */
let running: ScribeActions | null = null

export function applyScribeChange(change: FieldChange): ApplyResult {
  return running?.applyFromPanel(change) ?? { ok: false, reason: 'gone' }
}

const fieldBox = (el: HTMLElement): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/** The badge for the field: the count, clean, or the away line when the desktop is not there. */
const badgeLook = (c: ScribeContext, box: Rect) => {
  if (c.state?.state === 'away') {
    const line = awayLine(c.state.reason)
    const text = box.width >= AWAY_TEXT_WIDTH ? line : ''
    const at = badgeRect(box)
    return at ? { at, label: line, text, tone: 'away' as const } : null
  }
  const n = c.issues.length
  const at = badgeRect(box)
  return at
    ? {
        at,
        label: SCRIBE_COPY.badge(n),
        text: n ? String(n) : '',
        tone: n ? ('issues' as const) : ('clean' as const)
      }
    : null
}

export function startScribe(engine: WritingEngine = standInEngine): void {
  // Google Docs draws text on a canvas: rewrite from the right-click menu and the panel only.
  if (isCanvasEditor(location.href)) {
    return
  }
  let ctx: ScribeContext | null = null
  let stateAt = 0
  let composing = false
  let localTimer = 0
  let grammarTimer = 0
  let hoverTimer = 0
  let frame = 0
  let lastSent = ''
  let scribeActions: ScribeActions | null = null

  const check = () => {
    if (!ctx?.field || ctx.state?.state !== 'on') {
      return
    }
    const c = ctx
    const text = c.field!.text().slice(0, MAX_WRITING_CHARS)
    const local = engine
      .check(text, { dictionary: [...c.dictionary] })
      .filter((i) => !c.dictionary.has(text.slice(i.start, i.end).toLowerCase()))
    c.grammar = c.grammar.filter((g) => stillValid(text, g.issue, g.flagged))
    c.issues = mergeIssues(
      local,
      c.grammar.map((g) => g.issue)
    ).filter((i) => isLive(i) && !c.ignored.has(ignoreKey(i, text.slice(i.start, i.end))))
    c.draw()
  }

  const askGrammar = async () => {
    const c = ctx
    const due = c?.field && c.state?.state === 'on' ? grammarDue(c.field.text(), lastSent) : null
    if (!c || !due) {
      return
    }
    lastSent = due
    const res = await askWorker<GrammarResult>({ type: 'scribe.grammar', text: due })
    if (res?.ok && c.field) {
      c.grammar = res.issues.map((issue) => ({ issue, flagged: due.slice(issue.start, issue.end) }))
      check()
    }
  }

  const schedule = () => {
    window.clearTimeout(localTimer)
    window.clearTimeout(grammarTimer)
    localTimer = window.setTimeout(check, LOCAL_PAUSE_MS)
    grammarTimer = window.setTimeout(() => void askGrammar(), GRAMMAR_PAUSE_MS)
  }

  /** Underlines and badge for the field as drawn now. Runs in an animation frame. */
  const paint = () => {
    frame = 0
    const c = ctx
    if (!c?.field || !c.field.el.isConnected || c.state?.state === 'off') {
      c?.view.underline([])
      c?.view.badge(null)
      return
    }
    const box = fieldBox(c.field.el)
    const rects = c.issues.length
      ? c.field.rects(c.issues.map((i) => [i.start, i.end] as const))
      : []
    c.drawn = c.issues.map((issue, i) => ({
      issue,
      rects: (rects[i] ?? []).map((r) => clipRect(r, box)).filter((r): r is Rect => r !== null)
    }))
    c.view.underline(
      c.drawn.flatMap(({ issue, rects: rs }) =>
        rs
          .map((r) => underlineRect(r, box))
          .filter((r): r is Rect => r !== null)
          .map((rect) => ({ rect, category: issue.category }))
      )
    )
    c.view.badge(badgeLook(c, box))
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
    if (c.state?.state === 'on') {
      c.dictionary = new Set(c.state.dictionary.map((w) => w.toLowerCase()))
    }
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
    const view = createScribeView(
      () => ctx?.view.hideCard(),
      (e) => scribeActions?.onBadge(e)
    )
    ctx = {
      field: null,
      lastField: null,
      view,
      state: null,
      issues: [],
      grammar: [],
      ignored: new Set(),
      dictionary: new Set(),
      drawn: [],
      refresh: check,
      draw
    }
    scribeActions = createScribeActions(ctx)
    running = scribeActions
    return ctx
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
    check()
    void askGrammar()
    draw()
  }

  const detach = () => {
    if (!ctx?.field) {
      return
    }
    resize.disconnect()
    edits.disconnect()
    ctx.field = null
    ctx.issues = []
    ctx.view.hideCard()
    draw()
  }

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
        if (
          ctx?.field?.el === left &&
          now !== left &&
          !ctx.view.owns(now) &&
          !ctx.field.el.contains(now)
        ) {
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
      if (ctx?.field && ctx.field.el.contains(e.target as Node) && !composing) {
        ctx.view.hideCard()
        schedule()
        draw()
      }
    },
    true
  )
  document.addEventListener('keydown', (e) => scribeActions?.onKey(e), true)
  // A click on a flagged word opens its card; so does resting the pointer on one.
  document.addEventListener(
    'mouseup',
    (e) => {
      if (ctx?.field?.el.contains(e.target as Node)) {
        window.setTimeout(() => scribeActions?.openAtCaret(), 0)
      }
    },
    true
  )
  document.addEventListener(
    'mousemove',
    (e) => {
      window.clearTimeout(hoverTimer)
      const c = ctx
      if (!c?.drawn.length || c.view.cardOpen()) {
        return
      }
      const on = c.drawn.find((d) => hits(d.rects, { x: e.clientX, y: e.clientY }))
      if (on) {
        hoverTimer = window.setTimeout(() => scribeActions?.openIssue(on.issue), HOVER_MS)
      }
    },
    { capture: true, passive: true }
  )
  window.addEventListener('scroll', draw, { capture: true, passive: true })
  window.addEventListener('resize', draw, { passive: true })

  // Injected after load (no all-sites access): the person may already be in a box.
  void attach(document.activeElement)
}
