// The writing review's rewrites: one streamed version at a time with Another version, of the
// whole field or of one passage (a wall of text), written back in place, formatted in a rich box.
// A shell, behaviour-tested: the stream is shared/writing/stream.ts, tested.

import { useEffect, useRef, useState } from 'react'
import { IMPROVE, LAY_OUT, rewriteCall, type RewriteParts } from '@shared/writing/contracts'
import type { WritingFailure } from '@shared/writing/contracts'
import { markdownToHtml } from '@offgrid/writing'
import { markdownPlain } from '@shared/writing/markdown'
import type { FieldChange, WritingPanelRequest } from '@shared/writing/panel-contracts'
import type { FieldTarget } from '@shared/writing/review-route'
import { spanOf, wallItem, type Signals, type Span } from '@shared/writing/signals'
import { streamRewrite } from '@shared/writing/stream'
import { writingCall } from './useWriting'

/** One rewrite: as shown (plain), and as the model wrote it (Markdown for a rich box). */
export interface Version {
  readonly id: string
  readonly text: string
  readonly raw: string
}

/** A version as the picker shows it: Markdown stays Markdown, which the picker renders formatted. */
const versionOf = (raw: string, index: number): Version => ({ id: String(index), text: raw, raw })

export interface RewriteDeps {
  readonly text: string
  readonly markdown: string | null
  readonly target: FieldTarget | undefined
  readonly signals: Signals
  write(change: FieldChange, local: string): Promise<string | null>
  check(text: string): Promise<void>
  setText(text: string): void
  setNote(note: string | null): void
}

export function useRewrites(deps: RewriteDeps) {
  const { text, markdown, target, write, check, setText, setNote, signals } = deps
  const [parts, setParts] = useState<RewriteParts>(IMPROVE)
  const [versions, setVersions] = useState<readonly Version[]>([])
  const [rewriting, setRewriting] = useState(false)
  /** Why the last rewrite gave no version; the screen shows it with its next step. */
  const [failure, setFailure] = useState<WritingFailure | null>(null)
  const stream = useRef<{ cancel(): void } | null>(null)
  useEffect(() => () => stream.current?.cancel(), [])

  /** The passage being rewritten, when it is not the whole field (a wall of text). */
  const [passage, setPassage] = useState<Span | null>(null)
  /**
   * Versions come back as Markdown for a rich box, and for text to copy (Google Docs, a page): the
   * copy is formatted, so a list pasted into Docs is a list.
   */
  const formatted = markdown !== null || !target

  /** One streamed version; `more` asks for another beside the ones shown, unlike them. */
  const ask = (next: RewriteParts, more: boolean, only: Span | null = more ? passage : null) => {
    const kept = more ? versions : []
    const index = kept.length
    setPassage(only)
    setParts(next)
    setNote(null)
    setFailure(null)
    setRewriting(true)
    setVersions(kept)
    stream.current?.cancel()
    // A passage goes as its text; the whole field as its Markdown, so its shape comes back.
    const call = rewriteCall(only ? text.slice(only.start, only.end) : (markdown ?? text), next, {
      ...(formatted ? { markdown: true } : {}),
      ...(index ? { previous: kept.map((v) => v.raw) } : {})
    })
    if (!call) {
      setRewriting(false)
      return
    }
    const send = (request: Record<string, unknown>) =>
      writingCall<unknown>(request as unknown as WritingPanelRequest)
    stream.current = streamRewrite(call, { send, prefix: 'writing' }, (u) => {
      if (u.failure) {
        setRewriting(false)
        setVersions(kept)
        setFailure(u.failure)
        return
      }
      setRewriting(!u.done)
      setVersions([...kept, versionOf(u.text, index)])
    })
  }

  /** Where a version goes: the passage or the whole field, formatted in a rich box. */
  const changeFor = (version: Version): FieldChange => {
    if (passage) {
      const at = {
        start: passage.start,
        end: passage.end,
        expect: text.slice(passage.start, passage.end)
      }
      return markdown
        ? { kind: 'formatted', ...at, markdown: version.raw }
        : { kind: 'span', ...at, text: version.raw }
    }
    return markdown
      ? { kind: 'formatted', expect: text, markdown: version.raw }
      : { kind: 'all', expect: text, text: version.raw }
  }

  /** A wall of text: "Make a list" lays that passage out, in its own words. */
  const structure = (id: string) => {
    const found = signals.wallOfText.find((w, i) => wallItem(text, w, i).id === id)
    if (found) {
      ask(LAY_OUT, false, spanOf(found.span))
    }
  }

  /**
   * A version replaces the page's text in place: formatted for a rich box (lists and italics stay),
   * plain for a plain one. With no field to write into, it is copied.
   */
  const use = async (version: Version) => {
    if (!target) {
      // Copied formatted (lists, bold, italics, links) for editors such as Google Docs, and as
      // plain text without Markdown symbols for everywhere else.
      const item = new ClipboardItem({
        'text/html': new Blob([markdownToHtml(version.raw)], { type: 'text/html' }),
        'text/plain': new Blob([markdownPlain(version.raw)], { type: 'text/plain' })
      })
      await navigator.clipboard.write([item]).catch(() => undefined)
      setNote('Copied with its formatting. Paste to replace.')
      return
    }
    const next = await write(changeFor(version), version.text)
    if (next !== null) {
      setText(next)
      setVersions([])
      void check(next)
    }
  }

  return {
    formatted,
    parts,
    versions,
    rewriting,
    rewriteFailure: failure,
    structure,
    rewrite: (next: RewriteParts = parts) => ask(next, false),
    another: () => ask(parts, true),
    use,
    dismiss: () => {
      stream.current?.cancel()
      setRewriting(false)
      setVersions([])
    }
  }
}
