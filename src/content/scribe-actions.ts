// What a press in Scribe's badge or card does: apply a fix, mark it Wrong, learn a word, rewrite,
// open the full review, turn Scribe off here. A shell, excluded from coverage: the fix order,
// span shifts and request shapes are shared/writing, all tested.

import browser from 'webextension-polyfill'
import { SCRIBE_ACCESS_PATH, type RewriteMode, type RewriteResult } from '@shared/writing/contracts'
import { fixAllOrder, stillValid, type Issue } from '@shared/writing/issue'
import type { ApplyResult, FieldChange } from '@shared/writing/panel-contracts'
import type { Rect } from '@shared/writing/geometry'
import { askWorker, ignoreKey, type ScribeContext } from './scribe-context'
import {
  awayCard,
  busyCard,
  failedCard,
  issueCard,
  learnedCard,
  modesCard,
  offCard,
  optionsCard,
  summaryCard
} from './scribe-cards'

/** "Wrong" is sent to the desktop only once the Undo has had its chance. */
const UNDO_MS = 5000

export function createScribeActions(ctx: ScribeContext) {
  let shown: Issue | null = null

  const text = () => ctx.field?.text() ?? ''
  const anchorOf = (issue: Issue): Rect | null =>
    ctx.drawn.find((d) => d.issue.id === issue.id)?.rects[0] ?? null
  const close = () => {
    shown = null
    ctx.view.hideCard()
  }

  const openDesktop = (e: MouseEvent) => {
    void askWorker({ type: 'scribe.openDesktop', isTrusted: e.isTrusted })
    close()
  }

  const fix = (issue: Issue, replacement: string) => {
    const field = ctx.field
    const flagged = text().slice(issue.start, issue.end)
    if (!field || !stillValid(field.text(), issue, flagged)) {
      return
    }
    if (field.replace(issue.start, issue.end, replacement)) {
      void askWorker({ type: 'scribe.feedback', rule: issue.rule, verdict: 'accepted' })
    }
    close()
    ctx.refresh()
  }

  const wrong = (issue: Issue) => {
    const word = text().slice(issue.start, issue.end)
    const key = ignoreKey(issue, word)
    ctx.ignored.add(key)
    const send = window.setTimeout(
      () =>
        void askWorker({ type: 'scribe.feedback', rule: issue.rule, verdict: 'rejected', word }),
      UNDO_MS
    )
    const at = anchorOf(issue)
    ctx.refresh()
    if (at) {
      ctx.view.showCard(
        at,
        learnedCard(word, () => {
          window.clearTimeout(send)
          ctx.ignored.delete(key)
          close()
          ctx.refresh()
        })
      )
    }
  }

  const addWord = (issue: Issue) => {
    const word = text().slice(issue.start, issue.end)
    ctx.dictionary.add(word.toLowerCase())
    void askWorker({ type: 'scribe.feedback', rule: issue.rule, verdict: 'added', word })
    close()
    ctx.refresh()
  }

  const siteOff = (e: MouseEvent) => {
    void askWorker({ type: 'scribe.siteOff', isTrusted: e.isTrusted })
    ctx.state = { state: 'off' }
    ctx.issues = []
    const at = ctx.view.badgeAt()
    if (at) {
      ctx.view.showCard(at, offCard())
    }
    ctx.draw()
  }

  const openIssue = (issue: Issue) => {
    const at = anchorOf(issue)
    if (!at) {
      return
    }
    shown = issue
    const flagged = text().slice(issue.start, issue.end)
    ctx.view.showCard(
      at,
      issueCard(issue, flagged, {
        fix: (r) => fix(issue, r),
        wrong: () => wrong(issue),
        addWord: () => addWord(issue),
        siteOff
      })
    )
  }

  /** The span the person selected in the field, or the whole text. */
  const rewriteSpan = (): readonly [number, number] => {
    const el = ctx.field?.el
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const [s, e] = [el.selectionStart ?? 0, el.selectionEnd ?? 0]
      if (e > s) {
        return [s, e]
      }
    }
    return [0, text().length]
  }

  const rewrite = (mode: RewriteMode, at: Rect) => {
    const [start, end] = rewriteSpan()
    const source = text().slice(start, end)
    if (!source.trim()) {
      return
    }
    ctx.view.showCard(at, busyCard())
    void askWorker<RewriteResult>({ type: 'scribe.rewrite', text: source, mode }).then((res) => {
      if (!res?.ok) {
        ctx.view.showCard(at, failedCard(res?.reason ?? 'failed', openDesktop))
        return
      }
      ctx.view.showCard(
        at,
        optionsCard(res.options, (chosen) => {
          if (ctx.field && ctx.field.text().slice(start, end) === source) {
            ctx.field.replace(start, end, chosen)
          }
          close()
          ctx.refresh()
        })
      )
    })
  }

  const fixAll = () => {
    for (const issue of fixAllOrder(ctx.issues)) {
      fix(issue, issue.replacements[0] ?? '')
    }
  }

  const onBadge = (e: MouseEvent) => {
    if (!e.isTrusted) {
      return
    }
    const at = ctx.view.badgeAt()
    if (!at) {
      return
    }
    if (ctx.view.cardOpen() && !shown) {
      close()
      return
    }
    shown = null
    if (ctx.state?.state !== 'on') {
      ctx.view.showCard(
        at,
        ctx.state?.state === 'away' ? awayCard(ctx.state.reason, openDesktop) : offCard()
      )
      return
    }
    const access = ctx.state.allSites ? null : browser.runtime.getURL(SCRIBE_ACCESS_PATH)
    ctx.view.showCard(
      at,
      summaryCard(
        { issues: ctx.issues.length, fixable: fixAllOrder(ctx.issues).length },
        {
          fixAll: () => {
            close()
            fixAll()
          },
          rewrite: () =>
            ctx.view.showCard(
              at,
              modesCard((mode) => rewrite(mode, at))
            ),
          review: (ev) => {
            void askWorker({ type: 'scribe.review', text: text(), isTrusted: ev.isTrusted })
            close()
          },
          siteOff
        },
        access
      )
    )
  }

  /** Tab takes the card's first fix, Escape closes it. Only while an issue card is open. */
  const onKey = (e: KeyboardEvent) => {
    if (!shown || !ctx.view.cardOpen()) {
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Tab' && !e.shiftKey && shown.replacements.length > 0) {
      e.preventDefault()
      fix(shown, shown.replacements[0]!)
    }
  }

  const openAtCaret = () => {
    const at = ctx.field?.caret() ?? -1
    const on = ctx.issues.find((i) => at > i.start && at < i.end)
    if (on) {
      openIssue(on)
    } else if (shown) {
      // A click elsewhere in the box puts the word's card away.
      close()
    }
  }

  const applyFromPanel = (change: FieldChange): ApplyResult => {
    const field = ctx.lastField
    if (!field?.el.isConnected) {
      return { ok: false, reason: 'gone' }
    }
    const now = field.text()
    const [start, end] = change.kind === 'all' ? [0, now.length] : [change.start, change.end]
    if (now.slice(start, end) !== change.expect) {
      return { ok: false, reason: 'changed' }
    }
    const ok = field.replace(start, end, change.text)
    ctx.refresh()
    return ok ? { ok: true } : { ok: false, reason: 'changed' }
  }

  return { onBadge, onKey, openAtCaret, openIssue, applyFromPanel }
}

export type ScribeActions = ReturnType<typeof createScribeActions>
