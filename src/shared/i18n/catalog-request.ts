// A page's content script cannot load a catalog file itself (it is one IIFE, with no chunks, and the
// page would have to be granted the file). It asks the worker for the strings of one shipped locale.

import { localeByCode } from '@offgrid/i18n'
import { MESSAGE_SOURCE } from '../messaging/contracts'

export interface CatalogRequest {
  readonly type: 'i18n.catalog'
  readonly code: string
}

export const catalogRequest = (code: string): CatalogRequest => ({ type: 'i18n.catalog', code })

/** The request from an envelope, or null. Only a shipped locale's code is accepted. */
export function parseCatalogRequest(raw: unknown): CatalogRequest | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const env = raw as { source?: unknown; payload?: unknown }
  const p = env.payload as Record<string, unknown> | null
  if (env.source !== MESSAGE_SOURCE || typeof p !== 'object' || p === null) {
    return null
  }
  return p.type === 'i18n.catalog' && typeof p.code === 'string' && localeByCode(p.code)
    ? catalogRequest(p.code)
    : null
}
