// The writing review's state: the text, the desktop's review of it, rewrites, and fixes written
// back into the page's field. A shell, excluded from coverage: the fix order and span shifts
// are shared/writing/issue.ts, tested.

import { useCallback, useEffect, useState } from 'react'
import type { RewriteMode, RewriteResult } from '@shared/writing/contracts'
import type { Learned } from '@offgrid/writing'
import { FAILURE_COPY, learnedLine, SCRIBE_COPY } from '@shared/writing/copy'
import type { ReviewResult } from '@shared/writing/desktop-calls'
import { applyFix, fixAllOrder, shiftIssues, type Issue } from '@shared/writing/issue'
import type { ApplyResult, FieldChange } from '@shared/writing/panel-contracts'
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
  const [rewriting, setRewriting] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [taught, setTaught] = useState<Record<string, string>>({})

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
  const drop = (gone: Issue, edit?: { start: number; end: number; inserted: number }) =>
    setReview((r) =>
      r?.ok
        ? { ...r, issues: edit ? shiftIssues(r.issues, edit) : r.issues.filter((i) => i !== gone) }
        : r
    )

  /** Write a change into the page's field when there is one. False when the page refused it. */
  const write = async (change: FieldChange): Promise<boolean> => {
    if (!target) {
      return true
    }
    const res = await writingCall<ApplyResult>({ type: 'writing.apply', target, change })
    if (!res?.ok) {
      setNote(NOT_APPLIED)
    }
    return res?.ok === true
  }

  const fix = async (issue: Issue, replacement: string, current: string) => {
    const expect = current.slice(issue.start, issue.end)
    const ok = await write({
      kind: 'span',
      start: issue.start,
      end: issue.end,
      expect,
      text: replacement
    })
    if (ok) {
      void writingCall({
        type: 'writing.feedback',
        entry: {
          rule: issue.rule,
          category: issue.category,
          original: expect,
          suggested: replacement,
          accepted: true
        }
      })
    }
    return ok ? applyFix(current, issue, replacement) : null
  }

  const fixOne = async (issue: Issue, replacement: string) => {
    const next = await fix(issue, replacement, text)
    if (next !== null) {
      setText(next)
      drop(issue, { start: issue.start, end: issue.end, inserted: replacement.length })
    }
  }

  const fixAll = async (only: readonly string[]) => {
    let current = text
    for (const issue of fixAllOrder(issues.filter((i) => only.includes(i.id)))) {
      const next = await fix(issue, issue.replacements[0] ?? '', current)
      if (next === null) {
        break
      }
      current = next
    }
    setText(current)
    void check(current)
  }

  const wrong = async (issue: Issue) => {
    const word = text.slice(issue.start, issue.end)
    setTaught((t) => ({ ...t, [issue.id]: SCRIBE_COPY.learned(word) }))
    // The desktop says what it learned: a word, or the rule muted.
    const learned = await writingCall<Learned | null>({
      type: 'writing.feedback',
      entry: {
        rule: issue.rule,
        category: issue.category,
        original: word,
        suggested: issue.replacements[0] ?? '',
        accepted: false
      }
    })
    setTaught((t) => ({ ...t, [issue.id]: learnedLine(learned, word) }))
  }

  const rewrite = async (next: RewriteMode = mode) => {
    setMode(next)
    setOptions([])
    setNote(null)
    setRewriting(true)
    const res = await writingCall<RewriteResult>({ type: 'writing.rewrite', text, mode: next })
    setRewriting(false)
    if (res?.ok) {
      setOptions(res.options)
    } else {
      setNote(FAILURE_COPY[res?.reason ?? 'failed'])
    }
  }

  /** A rewrite replaces the page's text, or is copied when there is no field to write into. */
  const use = async (option: string) => {
    if (!target) {
      await navigator.clipboard.writeText(option).catch(() => undefined)
      setNote('Copied. Paste to replace.')
      return
    }
    if (await write({ kind: 'all', expect: text, text: option })) {
      setText(option)
      setOptions([])
      void check(option)
    }
  }

  return {
    target,
    text,
    setText,
    review,
    issues,
    busy,
    mode,
    options,
    rewriting,
    note,
    taught,
    check,
    fixOne,
    fixAll,
    ignore: (issue: Issue) => drop(issue),
    wrong,
    rewrite,
    use
  }
}

export type WritingReview = ReturnType<typeof useWritingReview>
