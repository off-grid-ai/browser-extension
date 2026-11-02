// The writing review's state: the text, the desktop's review of it, rewrites, and fixes written
// back into the page's field. A shell, behaviour-tested: the fix order and span shifts
// are shared/writing/issue.ts, tested.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Learned } from '@offgrid/writing'
import { learnedLine, learnedWord } from '@shared/writing/copy'
import type { ReviewResult } from '@shared/writing/desktop-calls'
import { applyFix, fixAllOrder, shiftIssues, type Issue } from '@shared/writing/issue'
import type { ApplyResult, FieldChange, FocusedReply } from '@shared/writing/panel-contracts'
import { NO_SIGNALS, soWhatItem, spanOf } from '@shared/writing/signals'
import { useRewrites } from './useRewrites'
import type { FieldTarget, WritingRoute } from '@shared/writing/review-route'
import type { Selected } from '@shared/writing/selection'
import { inSpan } from '@shared/writing/span-change'
import { writingCall } from './useWriting'

const NOT_APPLIED = 'The text changed in the page. Check again.'

export function useWritingReview(route: WritingRoute | null) {
  const [target, setTarget] = useState<FieldTarget | undefined>(route?.target)
  /** The text is this part of the field (a selection): every change goes back over it alone. */
  const [span, setSpan] = useState<Selected | undefined>(route?.span)
  const [text, setText] = useState(route?.text ?? '')
  /** Opened from the nav on a site where Scribe is off: the site, to turn it back on. */
  const [offSite, setOffSite] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewResult | null>(null)
  const [busy, setBusy] = useState(false)
  // The field as light Markdown (a rich box): shown formatted, rewritten and written back so.
  const [markdown, setMarkdown] = useState<string | null>(route?.markdown ?? null)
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

  /** "Rewrite" from the right-click menu: the rewrite starts as the screen opens. */
  const rewriteFirst = useRef(route?.rewrite === true)

  useEffect(() => {
    if (route) {
      if (!route.rewrite) {
        void check(route.text)
      }
      return
    }
    // Opened from the nav: start from the box the person is in on the active tab, if any.
    let current = true
    void writingCall<FocusedReply | null>({ type: 'writing.focused' }).then((field) => {
      if (!current || !field) {
        return
      }
      setText(field.text)
      setMarkdown(field.markdown ?? null)
      setTarget(field.target)
      setSpan(field.span)
      setOffSite(field.off ? field.site : null)
      if (!field.off) {
        void check(field.text)
      }
    })
    return () => {
      current = false
    }
  }, [check, route])

  const issues = review?.ok ? review.issues : []
  const drop = (gone: Issue, edit?: { start: number; end: number; inserted: number }) =>
    setReview((r) =>
      r?.ok
        ? { ...r, issues: edit ? shiftIssues(r.issues, edit) : r.issues.filter((i) => i !== gone) }
        : r
    )

  /**
   * Write a change into the page's field when there is one, in place, so its formatting stays.
   * Resolves to the field's text afterwards (the local copy when there is no field), or null when
   * the page refused it.
   */
  const write = async (change: FieldChange, local: string): Promise<string | null> => {
    if (!target) {
      return local
    }
    const res = await writingCall<ApplyResult>({
      type: 'writing.apply',
      target,
      change: inSpan(change, span)
    })
    if (!res?.ok) {
      setNote(NOT_APPLIED)
      return null
    }
    if (span && res.span) {
      // Still the selection, where it is now.
      setSpan({ start: res.span.start, end: res.span.end })
      if (res.span.markdown !== undefined) {
        setMarkdown(res.span.markdown)
      }
      return res.text.slice(res.span.start, res.span.end)
    }
    if (res.markdown !== undefined) {
      setMarkdown(res.markdown)
    }
    return res.text
  }

  const fix = async (issue: Issue, replacement: string, current: string) => {
    // What the review read there, never the page's latest text: the page refuses the fix when the
    // person has changed the word since. Fix all runs back to front, so these offsets still hold.
    const expect = text.slice(issue.start, issue.end)
    const local = applyFix(current, issue, replacement)
    const next = await write(
      { kind: 'span', start: issue.start, end: issue.end, expect, text: replacement },
      local
    )
    if (next !== null) {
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
    return next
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
    setTaught((t) => ({ ...t, [issue.id]: learnedWord(word) }))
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
    setTaught((t) => ({ ...t, [issue.id]: learned ? learnedLine(learned) : learnedWord(word) }))
  }

  /** One version of the field; `more` asks for another beside the ones shown. */
  const signals = review?.ok ? review.signals : NO_SIGNALS

  /** "So what?": the paragraph rewritten benefit first, in place of the paragraph. */
  const useSoWhat = async (id: string) => {
    const found = (signals.soWhat ?? []).find((s, i) => soWhatItem(s, i).id === id)
    if (!found?.rewrite) {
      return
    }
    const { start, end } = spanOf(found.paragraphSpan)
    const change: FieldChange = {
      kind: 'span',
      start,
      end,
      expect: text.slice(start, end),
      text: found.rewrite
    }
    const next = await write(change, text.slice(0, start) + found.rewrite + text.slice(end))
    if (next !== null) {
      setText(next)
      void check(next)
    }
  }

  const rw = useRewrites({ text, markdown, target, write, check, setText, setNote, signals })

  useEffect(() => {
    if (rewriteFirst.current) {
      rewriteFirst.current = false
      rw.rewrite()
    }
  }, [rw])

  return {
    target,
    span,
    text,
    setText,
    review,
    issues,
    busy,
    markdown,
    ...rw,
    note,
    taught,
    check,
    fixOne,
    fixAll,
    ignore: (issue: Issue) => drop(issue),
    wrong,
    signals,
    useSoWhat,
    offSite,
    turnOn: async () => {
      if (offSite) {
        await writingCall({ type: 'writing.siteOn', site: offSite })
        setOffSite(null)
        void check(text)
      }
    }
  }
}

export type WritingReview = ReturnType<typeof useWritingReview>
