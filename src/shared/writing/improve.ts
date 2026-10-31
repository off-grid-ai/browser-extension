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
  result: RewriteResult | null | 'working',
  model: ModelChoice | null
): ImproveChipState {
  if (result === 'working') {
    return { kind: 'working' }
  }
  if (result && !result.ok && result.reason === 'warming') {
    return { kind: 'warming' }
  }
  if (result && !result.ok && result.reason === 'no_model') {
    return { kind: 'no-model', model: model?.name ?? 'a model' }
  }
  return { kind: 'idle' }
}
