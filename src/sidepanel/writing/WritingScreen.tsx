// Scribe's full review in the side panel: the ui-library's ReviewPanel (every category, a score,
// Fix all, inline cards) and RewritePicker, the same components as the page, the desktop
// overlays and Notes. Opened from "Review all" in the page's card (fixes go back into that
// field), from "Rewrite with Off Grid AI" in the right-click menu (the selection, rewritten at
// once, Replace writes it back over the selection; page text outside a box is copied instead),
// or from the nav (the box the person is in, or its selection). Text can also be pasted in.

import { useContext, useState } from 'react'
import {
  ReviewPanel,
  RewritePicker,
  ScribeNotice,
  ScribeRoot,
  badgeNotice,
  type ScribeIssue
} from '@offgrid/operator-ui/scribe'
import { IMPROVE, MAX_VERSIONS, partsFrom, pickerRequest } from '@shared/writing/contracts'
import {
  FAILURE_COPY,
  FAILURE_STEP_LABEL,
  failureStep,
  SCRIBE_COPY,
  type FailureStep
} from '@shared/writing/copy'
import type { WritingFailure } from '@shared/writing/contracts'
import { PanelNavContext } from '../PanelNav'
import { openDesktopApp } from '../openDesktopApp'
import { toScribeIssue, type Issue } from '@shared/writing/issue'
import type { WritingRoute } from '@shared/writing/review-route'
import { Button } from '../Button'
import { Screen } from '../ui'
import { FIELD, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../field'
import { StatusLine } from '../alive-controls'
import { useWritingReview, type WritingReview } from './useWritingReview'
import { FormattedText } from './FormattedText'
import { markdownBlocks, SAME_TONE_LABEL, TONE_OPTIONS, WORDING_OPTIONS } from '@offgrid/writing'
import { soWhatItem, wallItem, youWeCount } from '@shared/writing/signals'
import { scribeWords } from '@shared/writing/scribe-words'

export function WritingScreen(props: {
  readonly route: WritingRoute | null
  readonly onBack: () => void
}) {
  const r = useWritingReview(props.route)
  return (
    <Screen title="Writing" onBack={props.onBack}>
      <div className="flex flex-col gap-3 p-3">
        {r.offSite && (
          <ScribeRoot copy={scribeWords()}>
            <ScribeNotice
              {...badgeNotice(
                { kind: 'off', site: r.offSite },
                () => void r.turnOn(),
                scribeWords()
              )!}
            />
          </ScribeRoot>
        )}
        {r.target && r.markdown ? (
          // The field as it looks in the page; fixes and rewrites go into the page itself.
          <FormattedText
            markdown={r.markdown}
            label={r.span ? 'Selected text in the page' : 'Text in the page'}
          />
        ) : (
          <textarea
            aria-label="Text to check"
            placeholder={SCRIBE_COPY.pasteHere}
            value={r.text}
            onChange={(e) => r.setText(e.target.value)}
            rows={6}
            className={`${FIELD} resize-y`}
          />
        )}
        <div className="flex items-center gap-2">
          <Button
            onClick={() => void r.check(r.text)}
            // Running, it shows as loading, still in its own colour: never pale as if off.
            disabled={!r.text.trim()}
            loading={r.busy}
            loadingLabel="Checking"
            // One primary at a time: Check, until the review or a rewrite shows its own.
            className={
              r.review || r.rewriting || r.versions.length ? SECONDARY_BUTTON : PRIMARY_BUTTON
            }
          >
            Check
          </Button>
          {/* Once the review or the versions show, they carry the next Rewrite (Another version), one
              at a time; at the most versions, this starts a fresh one. */}
          {!r.review?.ok && !(r.versions.length > 0 && r.versions.length < MAX_VERSIONS) && (
            <Button
              onClick={() => r.rewrite()}
              disabled={!r.text.trim()}
              loading={r.rewriting}
              loadingLabel="Rewriting"
              className={SECONDARY_BUTTON}
            >
              {SCRIBE_COPY.rewrite}
            </Button>
          )}
        </div>
        <ScribeRoot copy={scribeWords()}>
          {r.rewriteFailure && (
            <FailureNotice reason={r.rewriteFailure} retry={() => r.rewrite()} />
          )}
          <Rewrites review={r} />
          <Review review={r} />
        </ScribeRoot>
        <StatusLine text={r.note} className="text-meta text-text-secondary" />
        {/* Before any text: the other way in, so the empty panel still says what to do. */}
        {!r.text.trim() && !r.target && (
          <p className="text-meta text-text-secondary">
            Or select text on any page, then right-click and choose Rewrite with Off Grid AI.
          </p>
        )}
      </div>
    </Screen>
  )
}

function Rewrites({ review: r }: { readonly review: WritingReview }) {
  // The version the arrows moved to, kept until another version lands: then the newest shows.
  const [pick, setPick] = useState<{ readonly id: string; readonly of: number }>()
  if (!r.rewriting && r.versions.length === 0) {
    return null
  }
  const selectedId = pick?.of === r.versions.length ? pick.id : undefined
  return (
    <RewritePicker
      brand="none"
      options={r.versions}
      pending={r.rewriting}
      actions={WORDING_OPTIONS}
      tones={TONE_OPTIONS}
      sameToneLabel={SAME_TONE_LABEL}
      request={pickerRequest(r.parts)}
      original={r.markdown ?? r.text}
      {...(r.formatted ? { format: 'markdown' as const, markdownBlocks } : {})}
      {...(selectedId ? { selectedId } : {})}
      onSelect={(id) => setPick({ id, of: r.versions.length })}
      onRequestChange={(next) => r.rewrite(partsFrom(next))}
      onApply={(o) => {
        const version = r.versions.find((v) => v.id === o.id)
        if (version) {
          void r.use(version)
        }
      }}
      onDismiss={r.dismiss}
      {...(r.versions.length < MAX_VERSIONS && !r.rewriting ? { onAnother: r.another } : {})}
      applyLabel={r.target ? 'Replace' : 'Copy'}
    />
  )
}

function Review({ review: r }: { readonly review: WritingReview }) {
  const [active, setActive] = useState<string | undefined>()
  // No review before a check: an empty one would say "looks good" about text never read.
  if (!r.review && !r.busy) {
    return null
  }
  if (r.review && !r.review.ok) {
    return <FailureNotice reason={r.review.reason} retry={() => void r.check(r.text)} />
  }
  const byId = new Map(r.issues.map((i) => [i.id, i]))
  const on = (act: (issue: Issue) => void) => (s: ScribeIssue) => {
    const issue = byId.get(s.id)
    if (issue) {
      act(issue)
    }
  }
  return (
    <ReviewPanel
      issues={r.issues.map((i) => toScribeIssue(i, r.text))}
      {...(r.review?.ok && !r.busy && r.review.clean !== null ? { clean: r.review.clean } : {})}
      onRewrite={() => r.rewrite(IMPROVE)}
      {...(r.busy ? { pending: ['correctness', 'clarity', 'style', 'tone'] as const } : {})}
      {...(active ? { activeIssueId: active } : {})}
      onActiveIssueChange={setActive}
      onFixAll={(list) => void r.fixAll(list.map((s) => s.id))}
      onAccept={(s, replacement) => on((issue) => void r.fixOne(issue, replacement))(s)}
      onIgnore={on(r.ignore)}
      onWrong={on((issue) => void r.wrong(issue))}
      taught={r.taught}
      onRefresh={() => void r.check(r.text)}
      {...(r.signals.youWe ? { youWe: youWeCount(r.signals.youWe) } : {})}
      soWhat={(r.signals.soWhat ?? []).map(soWhatItem)}
      onUseSoWhat={(item) => void r.useSoWhat(item.id)}
      wallOfText={r.signals.wallOfText.map((w, i) => wallItem(r.text, w, i))}
      onStructure={(item) => r.structure(item.id)}
      // Inside Off Grid's own panel: no mark.
      brand="none"
    />
  )
}

/**
 * Why a check or a rewrite gave nothing, with the one step from here: Models and pairing are
 * screens of this panel, the desktop opens by its own link, anything else tries again.
 */
function FailureNotice(props: { readonly reason: WritingFailure; readonly retry: () => void }) {
  const nav = useContext(PanelNavContext)
  const step = failureStep(props.reason)
  const run: Record<FailureStep, () => void> = {
    models: () => nav?.openModels(),
    pair: () => nav?.openSettings(),
    'open-desktop': openDesktopApp,
    retry: props.retry
  }
  return (
    <ScribeNotice
      message={FAILURE_COPY[props.reason]}
      actionLabel={FAILURE_STEP_LABEL[step]}
      onAction={run[step]}
    />
  )
}
