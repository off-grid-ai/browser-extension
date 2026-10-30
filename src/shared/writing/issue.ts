// One writing issue in a text box, and the rules for showing and applying it. Pure.
//
// The shape follows the `Issue` type that `@offgrid/writing` publishes (offsets are UTF-16
// indices into the field's plain text). Until that package lands the extension's stand-in
// engine (./engine.ts) produces the same shape, so nothing here changes when it does.

export const ISSUE_CATEGORIES = ['spelling', 'grammar', 'clarity', 'style', 'tone'] as const
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number]

export interface Issue {
  readonly id: string
  readonly start: number
  readonly end: number
  readonly category: IssueCategory
  readonly message: string
  /** Best first. Empty when the issue has no one-tap fix. */
  readonly replacements: readonly string[]
  /** The rule that found it, for "Wrong" feedback. */
  readonly rule: string
}

/** Live underlines show correctness only; clarity, style and tone wait for the review. */
const LIVE: ReadonlySet<IssueCategory> = new Set(['spelling', 'grammar'])

export const isLive = (issue: Issue): boolean => LIVE.has(issue.category)

/** The text an issue covers. */
export const coveredText = (text: string, issue: Issue): string =>
  text.slice(issue.start, issue.end)

/** Valid against this text: inside it, non-empty, and still covering what it flagged. */
export function stillValid(text: string, issue: Issue, flagged?: string): boolean {
  if (issue.start < 0 || issue.end > text.length || issue.end <= issue.start) {
    return false
  }
  return flagged === undefined || coveredText(text, issue) === flagged
}

/**
 * Local and grammar-model issues for one text, in reading order, with overlaps dropped:
 * the first source keeps a span it already marked, so two underlines never stack.
 */
export function mergeIssues(...sources: readonly (readonly Issue[])[]): Issue[] {
  const kept: Issue[] = []
  for (const issue of sources.flat()) {
    if (!kept.some((k) => issue.start < k.end && k.start < issue.end)) {
      kept.push(issue)
    }
  }
  return kept.sort((a, b) => a.start - b.start || a.end - b.end)
}

/** The text after one fix. */
export function applyFix(text: string, issue: Issue, replacement: string): string {
  return text.slice(0, issue.start) + replacement + text.slice(issue.end)
}

/**
 * Move the remaining issues past an edit at [start, end) that inserted `inserted` characters.
 * Issues the edit touched are dropped; the next check finds them again if they still apply.
 */
export function shiftIssues(
  issues: readonly Issue[],
  edit: { readonly start: number; readonly end: number; readonly inserted: number }
): Issue[] {
  const delta = edit.inserted - (edit.end - edit.start)
  const out: Issue[] = []
  for (const issue of issues) {
    if (issue.end <= edit.start) {
      out.push(issue)
    } else if (issue.start >= edit.end) {
      out.push({ ...issue, start: issue.start + delta, end: issue.end + delta })
    }
  }
  return out
}

/** Issues that have a one-tap fix, applied right to left so earlier offsets stay true. */
export function fixAllOrder(issues: readonly Issue[]): Issue[] {
  return issues.filter((i) => i.replacements.length > 0).sort((a, b) => b.start - a.start)
}

const isCategory = (v: unknown): v is IssueCategory =>
  typeof v === 'string' && (ISSUE_CATEGORIES as readonly string[]).includes(v)

function validSpan(start: unknown, end: unknown, textLength: number): boolean {
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    (start as number) >= 0 &&
    (end as number) > (start as number) &&
    (end as number) <= textLength
  )
}

/** One issue from the desktop, checked against the text it was found in; null if malformed. */
export function parseIssue(raw: unknown, textLength: number): Issue | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const r = raw as Record<string, unknown>
  const { start, end } = r
  if (
    !validSpan(start, end, textLength) ||
    !isCategory(r.category) ||
    typeof r.message !== 'string'
  ) {
    return null
  }
  const replacements = Array.isArray(r.replacements)
    ? r.replacements.filter((x): x is string => typeof x === 'string').slice(0, 5)
    : []
  const rule = typeof r.rule === 'string' ? r.rule.slice(0, 64) : 'grammar-model'
  return {
    id: typeof r.id === 'string' ? r.id.slice(0, 128) : `${rule}:${start}:${end}`,
    start: start as number,
    end: end as number,
    category: r.category,
    message: r.message.slice(0, 280),
    replacements,
    rule
  }
}

export function parseIssues(raw: unknown, textLength: number): Issue[] {
  return Array.isArray(raw)
    ? raw.map((i) => parseIssue(i, textLength)).filter((i): i is Issue => i !== null)
    : []
}
