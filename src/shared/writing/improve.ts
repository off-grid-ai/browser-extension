// The Improve chip's state, and which model "Load model" asks the desktop to load. Pure.

import type { ImproveChipState } from '@offgrid/operator-ui/scribe'
import type { ModelsInventoryResponse } from '../bridge/media-protocol'
import type { RewriteResult } from './contracts'

export interface ModelChoice {
  readonly id: string
  readonly name: string
}

/** A chat model already on this computer, the active one first; null when there is none. */
export function modelToLoad(inv: ModelsInventoryResponse | null): ModelChoice | null {
  if (!inv) {
    return null
  }
  const local = inv.catalog.filter(
    (m) => (m.kind === 'text' || m.kind === 'chat') && !m.remote && inv.installed.includes(m.id)
  )
  const active = local.find((m) => m.id === inv.active.text)
  const pick = active ?? local[0]
  return pick ? { id: pick.id, name: pick.name } : null
}

/**
 * The chip while its paragraph is rewritten: working until the version lands, warming while the
 * model loads (the press waits), the one-line no-model state when no model is loaded (never a
 * dead press), idle otherwise.
 */
export function improveChipState(
  result: RewriteResult | null | 'working' | 'warming',
  model: ModelChoice | null
): ImproveChipState {
  if (result === 'working' || result === 'warming') {
    return { kind: result }
  }
  if (result && !result.ok && result.reason === 'no_model') {
    return { kind: 'no-model', model: model?.name ?? 'a model' }
  }
  return { kind: 'idle' }
}

/**
 * Whether the chat model is still starting, from the desktop's warm or status answer
 * (StatusResponse.rewriteModel.warming, or top-level `warming` from an earlier desktop).
 */
export function warmingOf(raw: unknown): boolean {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as {
    warming?: unknown
    rewriteModel?: { warming?: unknown } | null
  }
  return r.rewriteModel?.warming === true || r.warming === true
}
