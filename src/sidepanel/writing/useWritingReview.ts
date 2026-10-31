// The writing review's state: the text, the desktop's review of it, rewrites, and fixes written
// back into the page's field. A shell, excluded from coverage: the fix order and span shifts
// are shared/writing/issue.ts, tested.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RewriteMode } from '@shared/writing/contracts'
import type { Learned } from '@offgrid/writing'
import { FAILURE_COPY, learnedLine, SCRIBE_COPY } from '@shared/writing/copy'
import { markdownPlain } from '@shared/writing/markdown'
import type { ReviewResult } from '@shared/writing/desktop-calls'
import { applyFix, fixAllOrder, shiftIssues, type Issue } from '@shared/writing/issue'
import type {
  ApplyResult,
  FieldChange,
  FocusedReply,
  WritingPanelRequest
} from '@shared/writing/panel-contracts'
import { streamRewrite } from '@shared/writing/stream'
import type { FieldTarget, WritingRoute } from '@shared/writing/review-route'
import { writingCall } from './useWriting'

const NOT_APPLIED = 'The text changed in the page. Check again.'

/** One rewrite: as shown (plain), and as the model wrote it (Markdown for a rich box). */
export interface Version {
  readonly id: string
  readonly text: string
  readonly raw: string
}

const versionOf = (raw: string, index: number, md: boolean): Version => ({
  id: String(index),
  text: md ? markdownPlain(raw) : raw,
  raw
})

export function useWritingReview(route: WritingRoute | null) {
  const [target, setTarget] = useState<FieldTarget | undefined>(route?.target)
  const [text, setText] = useState(route?.text ?? '')
  /** Opened from the nav on a site where Scribe is off: the site, to turn it back on. */
  const [offSite, setOffSite] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<RewriteMode>('improve')
  // The field as light Markdown (a rich box): shown formatted, rewritten and written back so.
  const [markdown, setMarkdown] = useState<string | null>(route?.markdown ?? null)
  const [versions, setVersions] = useState<readonly Version[]>([])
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
    if (route) {
      void check(route.text)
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
    const res = await writingCall<ApplyResult>({ type: 'writing.apply', target, change })
    if (!res?.ok) {
      setNote(NOT_APPLIED)
      return null
    }
    if (res.markdown !== undefined) {
      setMarkdown(res.markdown)
    }
    return res.text
  }

  const fix = async (issue: Issue, replacement: string, current: string) => {
    const expect = current.slice(issue.start, issue.end)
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

  /** One version of the field; `more` asks for another beside the ones shown. */
  const stream = useRef<{ cancel(): void } | null>(null)
  useEffect(() => () => stream.current?.cancel(), [])

  /** One streamed version; `more` asks for another beside the ones shown, unlike them. */
  const ask = (next: RewriteMode, more: boolean) => {
    const kept = more ? versions : []
    const index = kept.length
    setMode(next)
    setNote(null)
    setRewriting(true)
    setVersions(kept)
    stream.current?.cancel()
    const call = {
      text: markdown ?? text,
      mode: next,
      ...(markdown ? { markdown: true } : {}),
      ...(index ? { previous: kept.map((v) => v.raw) } : {})
    }
    const send = (request: Record<string, unknown>) =>
      writingCall<unknown>(request as unknown as WritingPanelRequest)
    stream.current = streamRewrite(call, { send, prefix: 'writing' }, (u) => {
      if (u.failure) {
        setRewriting(false)
        setVersions(kept)
        setNote(FAILURE_COPY[u.failure])
        return
      }
      setRewriting(!u.done)
      setVersions([...kept, versionOf(u.text, index, markdown !== null)])
    })
  }

  /**
   * A version replaces the page's text in place: formatted for a rich box (lists and italics stay),
   * plain for a plain one. With no field to write into, it is copied.
   */
  const use = async (version: Version) => {
    if (!target) {
      await navigator.clipboard.writeText(version.text).catch(() => undefined)
      setNote('Copied. Paste to replace.')
      return
    }
    const change: FieldChange = markdown
      ? { kind: 'formatted', expect: text, markdown: version.raw }
      : { kind: 'all', expect: text, text: version.raw }
    const next = await write(change, version.text)
    if (next !== null) {
      setText(next)
      setVersions([])
      void check(next)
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
    markdown,
    versions,
    rewriting,
    note,
    taught,
    check,
    fixOne,
    fixAll,
    ignore: (issue: Issue) => drop(issue),
    wrong,
    rewrite: (next: RewriteMode = mode) => ask(next, false),
    another: () => ask(mode, true),
    offSite,
    turnOn: async () => {
      if (offSite) {
        await writingCall({ type: 'writing.siteOn', site: offSite })
        setOffSite(null)
        void check(text)
      }
    },
    dismiss: () => {
      stream.current?.cancel()
      setRewriting(false)
      setVersions([])
    },
    use
  }
}

export type WritingReview = ReturnType<typeof useWritingReview>
