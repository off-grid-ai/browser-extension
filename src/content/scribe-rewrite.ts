// Scribe's rewrite picker in the page: one version at a time from the desktop's model, "Another
// version" for the next (up to three), each shown against the original. It rewrites a span: the
// selection, the whole box, or the paragraph the Improve chip offers. In a rich box the span goes
// as Markdown and comes back as formatted HTML, so lists, bold and links survive; Replace is one
// undoable edit that Cmd+Z reverts. A shell, behaviour-tested: the Markdown, the formatted
// write and the request shapes are tested.

import type { RewriteOption } from '@offgrid/operator-ui/scribe'
import {
  MAX_VERSIONS,
  partsFrom,
  pickerRequest,
  rewriteCall,
  type RewriteParts,
  type RewriteResult
} from '@shared/writing/contracts'
import { FAILURE_COPY, SCRIBE_COPY } from '@shared/writing/copy'
import type { WritingFailure } from '@shared/writing/contracts'
import { streamRewrite, type StreamUpdate } from '@shared/writing/stream'
import { markdownBlocks, SAME_TONE_LABEL, TONE_OPTIONS, WORDING_OPTIONS } from '@offgrid/writing'
import { askWorker, type Anchor, type ScribeContext, type ScribeKit } from './scribe-context'
import { replyContext } from './reply-context'
import { readFormatted, writeFormatted } from '@shared/writing/formatted'

/** What to rewrite, and how the picker sits. */
export interface RewriteTarget {
  readonly start: number
  readonly end: number
  readonly anchor: Anchor
  /** Under the paragraph, as wide as the box (the Improve chip), not a floating card. */
  readonly inline?: boolean
  /** Focus the picker as it opens (from the selection chip): Enter replaces, Esc closes. */
  readonly focus?: boolean
  /** The text around a paragraph, so the version fits what comes before and after. */
  readonly context?: string
  /** Told how the first version went: the chip shows working, then idle or no-model. */
  onResult?(result: RewriteResult | 'working' | 'warming'): void
}

/** The span as sent: Markdown from a rich box (grown to whole blocks), plain text otherwise. */
interface Source {
  readonly start: number
  readonly end: number
  /** What goes to the model. */
  readonly text: string
  readonly markdown: boolean
  /** The box's text over the span when it was read: Replace only if it still holds it. */
  readonly flat: string
}

function sourceOf(ctx: ScribeContext, start: number, end: number): Source | null {
  const field = ctx.field
  if (!field) {
    return null
  }
  const f = field.kind === 'rich' ? readFormatted(field.el, start, end) : null
  const span = f ?? { start, end }
  const flat = field.text().slice(span.start, span.end)
  const text = f ? f.markdown : flat
  return text.trim() ? { ...span, text, markdown: f !== null, flat } : null
}

interface Version extends RewriteOption {
  /** As the model wrote it: Markdown for a rich box. */
  readonly raw: string
}

export function createRewriter(ctx: ScribeContext, kit: ScribeKit) {
  const { close, show, openDesktop } = kit

  /** Why no version came, with the next step: open the app, or try again. Never a dead end. */
  const failureNotice = (res: RewriteResult | null, retry: () => void) => {
    if (!res || res.ok) {
      return {}
    }
    const inApp = res.reason === 'offline' || res.reason === 'no_model'
    const next = inApp
      ? { actionLabel: SCRIBE_COPY.openApp, onAction: openDesktop }
      : { actionLabel: SCRIBE_COPY.tryAgain, onAction: retry }
    return { notice: { message: FAILURE_COPY[res.reason], ...next } }
  }

  /** Swap the source for a version, if the box still holds the source. */
  const apply = (source: Source, version: Version) => {
    const field = ctx.field
    const before = field?.text() ?? ''
    if (field && before.slice(source.start, source.end) === source.flat) {
      const ok = source.markdown
        ? writeFormatted(field.el, source, version.raw)
        : field.replace(source.start, source.end, version.raw)
      if (ok) {
        const grew = field.text().length - before.length
        const after = field.text().slice(source.start, source.end + grew)
        ctx.history.record({ field, start: source.start, before: source.flat, after })
      }
    }
    close()
    ctx.refresh()
  }

  const rewriteSpan = (target: RewriteTarget, parts: RewriteParts) => {
    const source = sourceOf(ctx, target.start, target.end)
    if (!source) {
      return
    }
    const key = `rewrite:${Date.now()}`
    const versions: Version[] = []
    let pending = true
    let failure: RewriteResult | null = null
    let stream: { cancel(): void } | null = null
    // The version the arrows moved to, kept until another version lands: then the newest shows.
    let pick: { readonly id: string; readonly of: number } | null = null
    const open = () => ctx.card?.key === key

    /** A version failed: it goes, and the card says why (or the chip does, for no model). */
    const fail = (index: number, reason: WritingFailure): boolean => {
      if (index === 0) {
        target.onResult?.({ ok: false, reason })
      }
      pending = false
      versions.splice(index)
      if (reason === 'no_model' && target.onResult) {
        // The chip says it, with Load model: no dead card under the paragraph.
        close()
        return false
      }
      failure = { ok: false, reason }
      return true
    }

    /** A piece landed: the version grows in place, and the chip follows the first version. */
    const grow = (index: number, u: StreamUpdate) => {
      // A rich box's version stays Markdown: the picker renders it formatted, as Replace writes it.
      versions[index] = { id: String(index), text: u.text, raw: u.text }
      pending = !u.done
      if (index !== 0) {
        return
      }
      if (u.done) {
        target.onResult?.({ ok: true, options: [u.text] })
      } else {
        // The model is still starting: the chip says Warming up until the first words land.
        target.onResult?.(u.warming && !u.text ? 'warming' : 'working')
      }
    }

    /** The version being written grows in place; the first piece shows as soon as it lands. */
    const update = (index: number, u: StreamUpdate) => {
      if (!u.failure) {
        grow(index, u)
      } else if (!fail(index, u.failure)) {
        return
      }
      ctx.draw()
    }

    const ask = () => {
      const index = versions.length
      pending = true
      failure = null
      ctx.draw()
      // A directed version answers the thread too: the message above the reply, read only.
      const thread = parts.direction ? replyContext(ctx.field?.el ?? null) : undefined
      const context = [thread, target.context].filter(Boolean).join('\n\n---\n\n')
      const call = rewriteCall(source.text, parts, {
        ...(context ? { context } : {}),
        ...(source.markdown ? { markdown: true } : {}),
        ...(index ? { previous: versions.map((v) => v.raw) } : {})
      })
      stream?.cancel()
      if (!call) {
        return
      }
      stream = streamRewrite(call, { send: askWorker, prefix: 'scribe' }, (u) => {
        if (open()) {
          update(index, u)
        }
      })
    }

    target.onResult?.('working')
    show({
      key,
      anchor: target.anchor,
      onClose: () => stream?.cancel(),
      body: () => ({
        kind: 'rewrite',
        ...(target.inline ? { inline: true } : {}),
        props: {
          options: versions,
          pending,
          actions: WORDING_OPTIONS,
          tones: TONE_OPTIONS,
          sameToneLabel: SAME_TONE_LABEL,
          request: pickerRequest(parts),
          original: source.text,
          ...(source.markdown ? { format: 'markdown' as const, markdownBlocks } : {}),
          variant: target.inline ? 'inline' : 'floating',
          ...(target.focus ? { autoFocus: true } : {}),
          ...(pick?.of === versions.length ? { selectedId: pick.id } : {}),
          onSelect: (id) => {
            pick = { id, of: versions.length }
            ctx.draw()
          },
          // Any part changed: the versions so far were for the old request, so start again.
          onRequestChange: (next) => rewriteSpan(target, partsFrom(next)),
          onApply: (option) => {
            const version = versions.find((v) => v.id === option.id)
            if (version) {
              apply(source, version)
            }
          },
          onDismiss: close,
          ...(versions.length < MAX_VERSIONS && !pending ? { onAnother: ask } : {}),
          ...failureNotice(failure, ask)
        }
      })
    })
    ask()
  }

  /** The selection, or the whole box when nothing is selected. */
  const rewrite = (parts: RewriteParts, anchor: Anchor) => {
    const field = ctx.field
    if (!field) {
      return
    }
    const [start, end] = field.selection() ?? [0, field.text().length]
    rewriteSpan({ start, end, anchor }, parts)
  }

  return { rewrite, rewriteSpan }
}
