// Scribe in the page: underlines as the person types, a badge with the count and tone, a card on
// hover or click. A shell (behaviour-tested): which fields, the checks, the offsets and the
// geometry are shared/writing and `@offgrid/writing`; this file only wires page events to them.
//
// What keeps it safe and quiet:
//   - Rules and spelling run here, with no network per keystroke. Only finished sentences go to
//     the worker for the grammar model, and only to the paired desktop. Text is never logged.
//   - Nothing runs during IME composition, and nothing in password, card, one-time-code or code
//     editor fields (shared/writing/fields.ts).
//   - The UI is a closed shadow root that takes no pointer events except on the badge and card.

import { isCanvasEditor, scribeField } from '@shared/writing/fields'
import { isLive, mergeIssues, stillValid, type Issue } from '@shared/writing/issue'
import type { GrammarResult, ScribeState } from '@shared/writing/contracts'
import { MAX_WRITING_CHARS } from '@shared/writing/contracts'
import type { ApplyResult, FieldChange } from '@shared/writing/panel-contracts'
import { GRAMMAR_PAUSE_MS, grammarDue, LOCAL_PAUSE_MS } from '@shared/writing/schedule'
import { adapterFor } from './scribe-fields'
import {
  askTone,
  toneFor,
  type ModelTone,
  viewFor,
  fieldBox,
  followFocus,
  followPointer,
  measure,
  underlines
} from './scribe-dom'
import { CHIP_PAUSE_MS } from './scribe-chip'
import { createFixHistory } from './scribe-undo'
import { setScribeKeys } from './scribe-loader'
import { createScribeView } from './scribe-view'
import { createScribeActions, type ScribeActions } from './scribe-actions'
import { askWorker, ignoreKey, ignoreOnce, type ScribeContext } from './scribe-context'

const STATE_MS = 30_000

/** The running Scribe's actions, for a fix the side panel sends back (content/index.ts). */
let running: ScribeActions | null = null
/** Starts Scribe's context in this frame: a fix can come for a box Scribe never attached to. */
let start: (() => unknown) | null = null

export function applyScribeChange(change: FieldChange): ApplyResult {
  start?.()
  return running?.applyFromPanel(change) ?? { ok: false, reason: 'gone' }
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
  let chipTimer = 0
  let frame = 0
  let lastSent = ''
  let modelTone: ModelTone | null = null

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
    if (mine !== checking || c.field !== field) {
      return
    }
    // The page changed the text while the check ran (an editor tidying after a fix): again.
    if (field.text().slice(0, MAX_WRITING_CHARS) !== text) {
      schedule()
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
    c.tone = toneFor(text, modelTone)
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
    modelTone = await askTone(due)
    void check()
  }

  const schedule = () => {
    window.clearTimeout(localTimer)
    window.clearTimeout(grammarTimer)
    localTimer = window.setTimeout(() => void check(), LOCAL_PAUSE_MS)
    grammarTimer = window.setTimeout(() => void askDesktop(), GRAMMAR_PAUSE_MS)
    window.clearTimeout(chipTimer)
    actions?.chip.hide()
    chipTimer = window.setTimeout(() => actions?.chip.onPause(), CHIP_PAUSE_MS)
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
      c.view.render({ badge: null, card: null, chip: null, selection: null })
      return
    }
    measure(c, box)
    c.view.underline(underlines(c, box))
    c.view.render(viewFor(c, box, actions))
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
      history: createFixHistory(),
      state: null,
      issues: [],
      grammar: [],
      ignored: new Set(),
      drawn: [],
      hoverId: null,
      tone: null,
      modelLoading: false,
      card: null,
      chip: null,
      selection: null,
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
  start = context

  const detach = () => {
    if (!ctx?.field) {
      return
    }
    resize.disconnect()
    edits.disconnect()
    ctx.field = null
    ctx.issues = []
    ctx.selection = null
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
    // A selection made while the state loaded gets its chip now.
    actions?.selected.onChange()
    void check()
    void askDesktop()
  }

  const inField = (target: EventTarget | null) => Boolean(ctx?.field?.el.contains(target as Node))

  followFocus({
    attach: (target) => void attach(target),
    leaves: (left, now) => {
      const stays = !ctx?.field || ctx.view.owns(now) || ctx.field.el.contains(now)
      if (ctx?.field?.el === left && !stays) {
        detach()
      }
    },
    ours: (target) => Boolean(ctx?.view.owns(target))
  })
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
        // The person typed: Cmd+Z is the page's again, and a rewrite of the old text stops.
        // Our own fixes are not trusted input.
        if (e.isTrusted) {
          ctx.history.forget()
          if (ctx.card?.key.startsWith('rewrite:')) {
            actions?.close()
          }
        }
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
  // At the window, ahead of the page: content.js listens from document_start (scribe-loader).
  setScribeKeys((e) => actions?.onKey(e))
  followPointer(
    () => ctx,
    () => actions
  )
  window.addEventListener('scroll', draw, { capture: true, passive: true })
  window.addEventListener('resize', draw, { passive: true })

  // Injected after load (no all-sites access): the person may already be in a box.
  void attach(document.activeElement)
}
