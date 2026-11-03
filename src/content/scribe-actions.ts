// What a press in Scribe's card does: apply a fix, ignore it, mark it Wrong, learn a word, open
// the full review, turn Scribe off or on here, and the card's keys. The badge is
// ./scribe-badge.ts, rewrites ./scribe-rewrite.ts. A shell, behaviour-tested: the fix
// order, span shifts and request shapes are shared/writing, all tested.

import { scribeKeyAction } from '@offgrid/operator-ui/scribe'
import { IMPROVE } from '@shared/writing/contracts'
import { learnedWord } from '@shared/writing/copy'
import { stillValid, toScribeIssue, type Issue } from '@shared/writing/issue'
import { isPartChange, type ApplyResult, type FieldChange } from '@shared/writing/panel-contracts'
import {
  askWorker,
  ignoreKey,
  ignoreOnce,
  type Anchor,
  type ScribeContext,
  type ScribeKit
} from './scribe-context'
import { createBadge } from './scribe-badge'
import { createRewriter } from './scribe-rewrite'
import { createChip } from './scribe-chip'
import { createSelectionChip } from './scribe-selection'
import { issueKeyAct } from './scribe-keys'
import { readFormatted, writeFormatted, writeFormattedAll } from '@shared/writing/formatted'
import { adapterFor, type FieldAdapter } from './scribe-fields'
import { scribeField } from '@shared/writing/fields'
import { toMarkdown } from '@shared/writing/markdown'

/** The desktop app's own link (desktop core): opens or focuses Off Grid. */
const OPEN_APP_URL = 'offgrid://open'

const MAC = /Mac|iPhone|iPad/.test(navigator.platform)

/** Where a change applies in the box's text: its span, or all of it. */
function spanOfChange(change: FieldChange, length: number): readonly [number, number] {
  if (change.kind === 'span') {
    return [change.start, change.end]
  }
  if (change.kind === 'formatted' && change.start !== undefined && change.end !== undefined) {
    return [change.start, change.end]
  }
  return [0, length]
}

/** A rich box's rewrite goes back formatted; a span or a plain box goes back as text. */
function writeChange(
  field: FieldAdapter,
  change: FieldChange,
  [start, end]: readonly [number, number]
): boolean {
  if (change.kind === 'formatted') {
    if (field.kind !== 'rich') {
      return false
    }
    return change.start === undefined
      ? writeFormattedAll(field.el, change.markdown)
      : writeFormatted(field.el, { start, end }, change.markdown)
  }
  return field.replace(start, end, change.text)
}

/**
 * The box after a change from the panel: its text and Markdown, and for a change to part of it,
 * where that part is now with its Markdown, so the panel goes on with the selection.
 */
function applied(
  field: FieldAdapter,
  change: FieldChange,
  span: { readonly start: number; readonly end: number }
): ApplyResult {
  const rich = field.kind === 'rich'
  const markdown = rich ? { markdown: toMarkdown(field.el) } : {}
  const part = rich ? readFormatted(field.el, span.start, span.end) : null
  return {
    ok: true,
    text: field.text(),
    ...markdown,
    ...(isPartChange(change)
      ? { span: { ...span, ...(part ? { markdown: part.markdown } : {}) } }
      : {})
  }
}

/** "Wrong" is sent to the desktop only once the Undo has had its chance. */
const UNDO_MS = 5000

/** The box the panel read, as asked (shared/writing/focused.ts): the one the person is in, even a
 *  box Scribe stays out of unasked (a rename box); else the last box Scribe checked. */
function askedField(ctx: ScribeContext): FieldAdapter | null {
  const asked = scribeField(document.activeElement, { invoked: true })
  if (asked && ctx.lastField?.el !== asked.el) {
    ctx.lastField = adapterFor(asked.el, asked.kind, () => ctx.view.mirrorHost())
  }
  return ctx.lastField
}

export function createScribeActions(ctx: ScribeContext) {
  let taught: { id: string; line: string; undo: () => void } | null = null

  const text = () => ctx.field?.text() ?? ''
  const site = location.hostname
  const badgeAt: Anchor = () => ctx.view.model().badge?.at ?? null
  const close = () => {
    ctx.card?.onClose?.()
    ctx.card = null
    taught = null
    ctx.draw()
  }
  const show = (card: NonNullable<ScribeContext['card']>) => {
    // A new card in place of one still streaming stops that stream.
    if (ctx.card && ctx.card.key !== card.key) {
      ctx.card.onClose?.()
    }
    ctx.card = card
    ctx.draw()
  }
  const trusted = () => ctx.view.gesture()

  /**
   * "Open Off Grid": offgrid://open opens or focuses the app on every desktop OS. Never paired, the
   * app alone is not enough, so the panel's pairing screen opens too.
   */
  const openDesktop = () => {
    ctx.view.follow(OPEN_APP_URL)
    if (ctx.state?.state === 'away' && ctx.state.reason === 'not_paired') {
      void askWorker({ type: 'scribe.openDesktop', isTrusted: trusted() })
    }
    close()
  }

  const kit: ScribeKit = { text, site, badgeAt, close, show, openDesktop }
  const { rewrite, rewriteSpan } = createRewriter(ctx, kit)
  const chip = createChip(ctx, rewriteSpan)
  const selected = createSelectionChip(ctx, rewriteSpan)

  const fix = (issue: Issue, replacement: string) => {
    const field = ctx.field
    const now = field?.text() ?? ''
    if (!field || !stillValid(now, issue)) {
      return
    }
    const original = now.slice(issue.start, issue.end)
    if (field.replace(issue.start, issue.end, replacement)) {
      ctx.history.record({ field, start: issue.start, before: original, after: replacement })
      void askWorker({
        type: 'scribe.feedback',
        rule: issue.rule,
        category: issue.category,
        original,
        suggested: replacement,
        accepted: true
      })
    }
    close()
    ctx.refresh()
  }

  /** The card keeps its place and says what it learned, with Undo, until it closes. */
  const learned = (issue: Issue, word: string, undo: () => void) => {
    taught = {
      id: issue.id,
      line: learnedWord(word),
      undo: () => {
        undo()
        close()
        ctx.refresh()
      }
    }
    ctx.refresh()
  }

  const wrong = (issue: Issue) => {
    const word = text().slice(issue.start, issue.end)
    const key = ignoreKey(issue, word)
    ctx.ignored.add(key)
    const send = window.setTimeout(
      () =>
        void askWorker({
          type: 'scribe.feedback',
          rule: issue.rule,
          category: issue.category,
          original: word,
          suggested: issue.replacements[0] ?? '',
          accepted: false
        }),
      UNDO_MS
    )
    learned(issue, word, () => {
      window.clearTimeout(send)
      ctx.ignored.delete(key)
    })
  }

  const addWord = (issue: Issue) => {
    const word = text().slice(issue.start, issue.end)
    // The worker's checker learns it at once; the next check no longer flags it.
    void askWorker({ type: 'scribe.teach', word, known: true }).then(ctx.refresh)
    learned(issue, word, () => {
      void askWorker({ type: 'scribe.teach', word, known: false }).then(ctx.refresh)
    })
  }

  const setSite = (off: boolean) => {
    void askWorker({ type: off ? 'scribe.siteOff' : 'scribe.siteOn', isTrusted: trusted() })
    // Back on: the next check asks the worker for the state again.
    ctx.state = off ? { state: 'off' } : null
    ctx.card = null
    ctx.refresh()
    ctx.draw()
  }

  const review = () => {
    const field = ctx.field
    const markdown = field?.kind === 'rich' ? toMarkdown(field.el) : ''
    const formatted = markdown ? { markdown } : {}
    void askWorker({ type: 'scribe.review', text: text(), ...formatted, isTrusted: trusted() })
    close()
  }

  /** The span the person selected in a plain field, or the whole text. */
  const issueProps = (issue: Issue, index: number) => {
    const step = (by: number) => {
      const next = ctx.issues[index + by]
      if (next) {
        openIssue(next)
      }
    }
    const held = taught?.id === issue.id ? taught : null
    return {
      issue: toScribeIssue(issue, text()),
      position: { index: Math.max(0, index), total: ctx.issues.length },
      onAccept: (r: string) => fix(issue, r),
      onIgnore: () => {
        ctx.ignored.add(ignoreOnce(issue, text().slice(issue.start, issue.end)))
        close()
        ctx.refresh()
      },
      onDismiss: close,
      onWrong: () => wrong(issue),
      ...(held ? { taught: held.line, onUndoTaught: held.undo } : {}),
      ...(issue.category === 'spelling' ? { onAddToDictionary: () => addWord(issue) } : {}),
      onDisableSite: () => setSite(true),
      site,
      ...(index > 0 ? { onPrevious: () => step(-1) } : {}),
      ...(index < ctx.issues.length - 1 ? { onNext: () => step(1) } : {})
    }
  }

  /** Bumped by Tab: the open card morphs the word into the fix, then accepts it once. */
  let acceptRequest = 0

  function openIssue(issue: Issue): void {
    const anchor: Anchor = () =>
      ctx.drawn.find((d) => d.issue.id === issue.id)?.rects[0] ?? badgeAt()
    show({
      key: `issue:${issue.id}`,
      anchor,
      body: () => ({
        kind: 'issue',
        props: {
          ...issueProps(
            issue,
            ctx.issues.findIndex((i) => i.id === issue.id)
          ),
          acceptRequest,
          // The card's own icon buttons, as in the desktop app and Notes.
          onRewrite: () => rewrite(IMPROVE, anchor),
          onReviewAll: review
        }
      })
    })
  }

  /** The first press on the badge asks for all-sites access, once, from our extension page. */
  const badgeProps = createBadge(ctx, kit, { openIssue, rewrite, setSite })

  /** Tab, Esc and the arrows act on the open issue card while focus stays in the field. */
  /**
   * Keys Scribe acts on: undo or redo of its own fix, then Tab, Esc and the arrows on an open
   * issue card. A key used here is stopped, so the page does not also act on it (Gmail would move
   * focus out of the message on Tab). Runs at the window, before the page's own handlers.
   */
  const onKey = (e: KeyboardEvent) => {
    if (ctx.history.onKey(e, MAC)) {
      ctx.refresh()
      return
    }
    if (chip.onKey(e) || selected.onKey(e)) {
      return
    }
    const card = ctx.card?.body()
    const action = card?.kind === 'issue' ? scribeKeyAction(e) : null
    if (!action || card?.kind !== 'issue' || !ctx.field?.el.contains(e.target as Node)) {
      return
    }
    const act = issueKeyAct(action, card.props, () => {
      acceptRequest += 1
      ctx.draw()
    })
    if (act) {
      e.preventDefault()
      e.stopImmediatePropagation()
      act()
    }
  }

  const openAtCaret = () => {
    const at = ctx.field?.caret() ?? -1
    const on = ctx.issues.find((i) => at > i.start && at < i.end)
    if (on) {
      openIssue(on)
    } else if (ctx.card?.key.startsWith('issue:')) {
      // A click elsewhere in the box puts the word's card away.
      close()
    }
  }

  /** A change from the side panel's review, written into the box it was read from. */
  const applyFromPanel = (change: FieldChange): ApplyResult => {
    const field = askedField(ctx)
    if (!field?.el.isConnected) {
      return { ok: false, reason: 'gone' }
    }
    const now = field.text()
    const [start, end] = spanOfChange(change, now.length)
    if (now.slice(start, end) !== change.expect) {
      return { ok: false, reason: 'changed' }
    }
    const ok = writeChange(field, change, [start, end])
    const after = field.text()
    const span = { start, end: end + after.length - now.length }
    if (ok) {
      ctx.history.record({
        field,
        start,
        before: change.expect,
        after: after.slice(start, span.end)
      })
    }
    ctx.refresh()
    return ok ? applied(field, change, span) : { ok: false, reason: 'changed' }
  }

  return { badgeProps, chip, selected, onKey, openAtCaret, openIssue, applyFromPanel, close }
}

export type ScribeActions = ReturnType<typeof createScribeActions>
