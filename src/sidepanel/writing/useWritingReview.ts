// The writing review's state: the text, the desktop's review of it, rewrites, and fixes written
// back into the page's field. A shell, excluded from coverage: the fix order and span shifts
// are shared/writing/issue.ts, tested.

import { useCallback, useEffect, useState } from 'react'
import type { RewriteMode, RewriteResult } from '@shared/writing/contracts'
import { FAILURE_COPY } from '@shared/writing/copy'
import type { ReviewResult } from '@shared/writing/desktop-calls'
import { applyFix, fixAllOrder, shiftIssues, type Issue } from '@shared/writing/issue'
import type { ApplyResult } from '@shared/writing/panel-contracts'
import type { WritingRoute } from '@shared/writing/review-route'
import { writingCall } from './useWriting'

const NOT_APPLIED = 'The text changed in the page. Check again.'

export function useWritingReview(route: WritingRoute | null) {
  const target = route?.target
  const [text, setText] = useState(route?.text ?? '')
  const [review, setReview] = useState<ReviewResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<RewriteMode>('improve')
  const [options, setOptions] = useState<readonly string[]>([])
  const [note, setNote] = useState<string | null>(null)

  const check = useCallback(async (value: string) => {
    if (!value.trim()) {
      return
    }
    setBusy(true)
    setReview(await writingCall<ReviewResult>({ type: 'writing.review', text: value }))
    setBusy(false)
  }, [])

  useEffect(() => {
    void check(route?.text ?? '')
  }, [check, route?.text])

  const issues = review?.ok ? review.issues : []

  /** One fix, written into the page's field when there is one, and into this copy. */
  const fix = async (issue: Issue, current: string): Promise<string | null> => {
    const replacement = issue.replacements[0] ?? ''
    if (target) {
      const res = await writingCall<ApplyResult>({
        type: 'writing.apply',
        target,
        change: {
          kind: 'span',
          start: issue.start,
          end: issue.end,
          expect: current.slice(issue.start, issue.end),
          text: replacement
        }
      })
      if (!res?.ok) {
        setNote(NOT_APPLIED)
        return null
      }
    }
    return applyFix(current, issue, replacement)
  }

  const fixOne = async (issue: Issue) => {
    const next = await fix(issue, text)
    if (next !== null && review?.ok) {
      setText(next)
      const inserted = (issue.replacements[0] ?? '').length
      setReview({
        ...review,
        issues: shiftIssues(issues, { start: issue.start, end: issue.end, inserted })
      })
    }
  }

  const fixAll = async () => {
    let current = text
    for (const issue of fixAllOrder(issues)) {
      const next = await fix(issue, current)
      if (next === null) {
        break
      }
      current = next
    }
    setText(current)
    void check(current)
  }

  const rewrite = async () => {
    setOptions([])
    setNote(null)
    setBusy(true)
    const res = await writingCall<RewriteResult>({ type: 'writing.rewrite', text, mode })
    setBusy(false)
    if (res?.ok) {
      setOptions(res.options)
    } else {
      setNote(FAILURE_COPY[res?.reason ?? 'failed'])
    }
  }

  const use = async (option: string) => {
    if (target) {
      const res = await writingCall<ApplyResult>({
        type: 'writing.apply',
        target,
        change: { kind: 'all', expect: text, text: option }
      })
      if (!res?.ok) {
        setNote(NOT_APPLIED)
        return
      }
    }
    setText(option)
    setOptions([])
    void check(option)
  }

  return {
    target,
    text,
    setText,
    review,
    issues,
    busy,
    mode,
    setMode,
    options,
    note,
    check,
    fixOne,
    fixAll,
    rewrite,
    use,
    fixable: fixAllOrder(issues).length
  }
}

export type WritingReview = ReturnType<typeof useWritingReview>
