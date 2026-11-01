// The panel's review: the desktop's findings merged with the extension's own live check (rules and
// spelling, run in the worker), so the review never reads clean while the page underlines a word.
// Pure.

import { defaultSeverityFor, scoreText, type Issue as EngineIssue } from '@offgrid/writing'
import type { ReviewResult } from './desktop-calls'
import { mergeIssues, type Issue } from './issue'
import { NO_SIGNALS } from './signals'

/** The desktop's refusals that the live check must not paper over: Scribe is not on for this person. */
const GATED = new Set(['pro_required', 'not_paired'])

const toEngine = (issue: Issue): EngineIssue => ({
  span: [issue.start, issue.end],
  category: issue.category,
  severity: defaultSeverityFor(issue.category),
  message: issue.message,
  replacements: [...issue.replacements],
  source: 'rules',
  ruleId: issue.rule
})

/**
 * The desktop's review with the live check's issues added where the desktop has none at that
 * place. The score is the lower of the desktop's and the merged issues' own. When the desktop
 * did not answer (not running, failed), the live check alone still shows.
 */
export function mergeReview(
  desktop: ReviewResult,
  local: readonly Issue[],
  text: string
): ReviewResult {
  if (!desktop.ok && GATED.has(desktop.reason)) {
    return desktop
  }
  const found = desktop.ok ? desktop.issues : []
  const issues = mergeIssues(found, local)
  const ours = scoreText(text, issues.map(toEngine))
  const score = desktop.ok && desktop.score !== null ? Math.min(desktop.score, ours) : ours
  const signals = desktop.ok ? desktop.signals : NO_SIGNALS
  // Clean only when the desktop says so and the live check found nothing either: one story.
  const quiet = signals.wallOfText.length === 0 && signals.soWhat.length === 0
  const desktopClean = desktop.ok && desktop.clean !== null ? desktop.clean : quiet
  return {
    ok: true,
    score: Math.round(score),
    clean: issues.length === 0 && desktopClean,
    issues,
    signals
  }
}
