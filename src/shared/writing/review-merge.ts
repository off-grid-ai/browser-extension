// The panel's review: the desktop's findings merged with the extension's own live check (rules and
// spelling, run in the worker) by shared's mergeReview, so the review never reads clean while the
// page underlines a word. The extension adds only the refusal: when Scribe is not on for this
// person, the review says why rather than reviewing anyway. Pure.

import {
  defaultSeverityFor,
  mergeReview as merge,
  type Issue as EngineIssue
} from '@offgrid/writing'
import type { ReviewResult } from './desktop-calls'
import { fromEngine, type Issue } from './issue'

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

/** The desktop's review with the live check's issues; the live check alone when it did not answer. */
export function mergeReview(
  desktop: ReviewResult,
  local: readonly Issue[],
  text: string
): ReviewResult {
  if (!desktop.ok && GATED.has(desktop.reason)) {
    return desktop
  }
  const merged = merge(
    desktop.ok
      ? { issues: desktop.issues.map(toEngine), signals: desktop.signals, score: desktop.score }
      : null,
    local.map(toEngine),
    text
  )
  // Back to the extension's issues, keeping each one's own id and rule.
  const byPlace = new Map(
    [...local, ...(desktop.ok ? desktop.issues : [])].map((i) => [
      `${i.start}:${i.end}:${i.rule}`,
      i
    ])
  )
  const issues = merged.issues.map((e) => {
    const flat = fromEngine(e)
    return byPlace.get(`${flat.start}:${flat.end}:${flat.rule}`) ?? flat
  })
  return { ok: true, score: merged.score, clean: merged.clean, issues, signals: merged.signals }
}
