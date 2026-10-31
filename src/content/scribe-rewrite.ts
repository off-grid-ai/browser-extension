// Scribe's rewrite picker in the page: three versions from the desktop's model, in the ways the
// card offers, applied to the selection or the whole box. A shell, excluded from coverage.

import type { RewriteOption } from '@offgrid/operator-ui/scribe'
import { REWRITE_MODES, type RewriteMode, type RewriteResult } from '@shared/writing/contracts'
import { FAILURE_COPY, REWRITE_LABEL, SCRIBE_COPY } from '@shared/writing/copy'
import { askWorker, type Anchor, type ScribeContext, type ScribeKit } from './scribe-context'

const MODES = REWRITE_MODES.map((id) => ({ id, label: REWRITE_LABEL[id] }))

export function createRewriter(ctx: ScribeContext, kit: ScribeKit) {
  const { text, close, show, openDesktop } = kit
  const rewriteSpan = (): readonly [number, number] => {
    const el = ctx.field?.el
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const [s, e] = [el.selectionStart ?? 0, el.selectionEnd ?? 0]
      if (e > s) {
        return [s, e]
      }
    }
    return [0, text().length]
  }

  const failureNotice = (res: RewriteResult | null) => {
    if (!res || res.ok) {
      return {}
    }
    const next = res.reason === 'offline' || res.reason === 'no_model'
    return {
      notice: {
        message: FAILURE_COPY[res.reason],
        ...(next ? { actionLabel: SCRIBE_COPY.openApp, onAction: openDesktop } : {})
      }
    }
  }

  const rewrite = (mode: RewriteMode, anchor: Anchor) => {
    const [start, end] = rewriteSpan()
    const source = text().slice(start, end)
    if (!source.trim()) {
      return
    }
    const key = `rewrite:${Date.now()}`
    let options: RewriteOption[] = []
    let result: RewriteResult | null = null
    const apply = (option: RewriteOption) => {
      const field = ctx.field
      if (
        field &&
        field.text().slice(start, end) === source &&
        field.replace(start, end, option.text)
      ) {
        ctx.history.record({ field, start, before: source, after: option.text })
      }
      close()
      ctx.refresh()
    }
    show({
      key,
      anchor,
      body: () => ({
        kind: 'rewrite',
        props: {
          options,
          pending: result === null,
          modes: MODES,
          mode,
          onModeChange: (m) => rewrite(m as RewriteMode, anchor),
          onApply: apply,
          onDismiss: close,
          onRetry: () => rewrite(mode, anchor),
          ...failureNotice(result)
        }
      })
    })
    void askWorker<RewriteResult>({ type: 'scribe.rewrite', text: source, mode }).then((res) => {
      if (ctx.card?.key !== key) {
        return
      }
      result = res ?? { ok: false, reason: 'failed' }
      options = result.ok ? result.options.map((t, i) => ({ id: String(i), text: t })) : []
      ctx.draw()
    })
  }

  return rewrite
}
