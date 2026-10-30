// Scribe's full review in the side panel: every category with a score, Fix all, and rewrites to
// pick from. Opened from "Review all" in the page's card (fixes go back into that field) or from
// "Rewrite with Off Grid AI" in the right-click menu (Google Docs and any selection: the panel
// copies, since it cannot write there). Text can also be pasted in.
//
// The card, badge and review panel are meant to be one ui-library component on every surface;
// until scribe-ui-library publishes it, this screen is built from the panel's shared controls.

import { useId } from 'react'
import { Check, Copy } from '@phosphor-icons/react'
import { REWRITE_MODES } from '@shared/writing/contracts'
import { CATEGORY_LABEL, FAILURE_COPY, REWRITE_LABEL, SCRIBE_COPY } from '@shared/writing/copy'
import type { Issue } from '@shared/writing/issue'
import type { WritingRoute } from '@shared/writing/review-route'
import { Button } from '../Button'
import { IconButton } from '../IconButton'
import { PillTabs, Screen, SectionLabel } from '../ui'
import { StatusLine } from '../alive-controls'
import { Working } from '../alive-states'
import { useWritingReview, type WritingReview } from './useWritingReview'

export function WritingScreen(props: {
  readonly route: WritingRoute | null
  readonly onBack: () => void
}) {
  const r = useWritingReview(props.route)
  const { target, text, review, busy } = r
  const tabsId = useId()
  return (
    <Screen title="Writing" onBack={props.onBack}>
      <div className="flex flex-col gap-3 p-3">
        <textarea
          aria-label="Text to check"
          value={text}
          onChange={(e) => r.setText(e.target.value)}
          rows={6}
          className="w-full resize-y rounded-md border border-border-light bg-surface/60 p-2 text-meta text-text"
        />
        {!target && text && <p className="text-meta text-text-muted">{SCRIBE_COPY.canvas}</p>}
        <div className="flex items-center gap-2">
          <Button
            onClick={() => void r.check(text)}
            disabled={!text.trim() || busy}
            className="rounded-md border border-border-light px-3 py-1 text-meta text-text"
          >
            Check
          </Button>
          <FixAllAndScore review={r} />
        </div>
        {busy && <Working>Checking</Working>}
        {review && !review.ok && (
          <p role="status" className="text-meta text-text-secondary">
            {FAILURE_COPY[review.reason]}
          </p>
        )}
        {review?.ok && (
          <IssueList
            issues={r.issues}
            text={text}
            onFix={target ? (i) => void r.fixOne(i) : null}
          />
        )}
        <section aria-label={SCRIBE_COPY.rewrite} className="flex flex-col gap-2">
          <SectionLabel>{SCRIBE_COPY.rewrite}</SectionLabel>
          <PillTabs
            label="Rewrite style"
            idBase={tabsId}
            tabs={REWRITE_MODES.map((m) => ({ id: m, label: REWRITE_LABEL[m] }))}
            value={r.mode}
            onChange={r.setMode}
          />
          <Button
            onClick={() => void r.rewrite()}
            disabled={!text.trim() || busy}
            className="self-start rounded-md bg-primary px-3 py-1 text-meta text-background"
          >
            {SCRIBE_COPY.rewrite}
          </Button>
          <RewriteOptions
            options={r.options}
            onUse={target ? (option) => void r.use(option) : null}
          />
        </section>
        <StatusLine text={r.note} className="text-meta text-text-secondary" />
      </div>
    </Screen>
  )
}

function IssueList(props: {
  readonly issues: readonly Issue[]
  readonly text: string
  /** Null when there is no field to write into: the list is read-only. */
  readonly onFix: ((issue: Issue) => void) | null
}) {
  const { onFix, text } = props
  return (
    <section aria-label="Issues">
      <SectionLabel>{SCRIBE_COPY.badge(props.issues.length)}</SectionLabel>
      <ul className="flex flex-col">
        {props.issues.map((issue) => (
          <li
            key={issue.id}
            className="flex items-center gap-2 border-b border-border py-1.5 text-meta"
          >
            <span className="w-16 shrink-0 text-label uppercase text-text-muted">
              {CATEGORY_LABEL[issue.category]}
            </span>
            <span className="min-w-0 flex-1 truncate" title={issue.message}>
              <s className="text-text-muted">{text.slice(issue.start, issue.end)}</s>
              {issue.replacements[0] !== undefined && <> {issue.replacements[0]}</>}
            </span>
            {onFix && issue.replacements.length > 0 && (
              <IconButton label="Apply fix" onClick={() => onFix(issue)}>
                <Check size={14} />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function RewriteOptions(props: {
  readonly options: readonly string[]
  /** Null when there is no field to write into: copy only. */
  readonly onUse: ((option: string) => void) | null
}) {
  const { onUse } = props
  return props.options.map((option) => (
    <div
      key={option}
      className="flex items-start gap-1 rounded-md border border-border-light p-2 text-meta"
    >
      <p className="min-w-0 flex-1 whitespace-pre-wrap">{option}</p>
      <IconButton label="Copy" onClick={() => void navigator.clipboard.writeText(option)}>
        <Copy size={14} />
      </IconButton>
      {onUse && (
        <IconButton label="Replace in the page" onClick={() => onUse(option)}>
          <Check size={14} />
        </IconButton>
      )}
    </div>
  ))
}

function FixAllAndScore(props: { readonly review: WritingReview }) {
  const { target, fixable, fixAll, review } = props.review
  return (
    <>
      {target && fixable > 0 && (
        <Button
          onClick={() => void fixAll()}
          className="rounded-md bg-primary px-3 py-1 text-meta text-background"
        >
          {SCRIBE_COPY.fixAll(fixable)}
        </Button>
      )}
      {review?.ok && review.score !== null && (
        <span className="ml-auto font-mono text-meta text-text-secondary" aria-label="Score">
          {review.score}/100
        </span>
      )}
    </>
  )
}
