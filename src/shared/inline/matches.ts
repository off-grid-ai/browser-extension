// What a page's frame is told about the vault for a field: how many saved items fit, and a ticket for
// the picker frame to list them. Never which items. Pure.

import type { VaultGate } from '../vault/gate'
import { TICKET } from './frame-message'

export type InlineMatches =
  | {
      readonly state: 'ready'
      readonly site: string
      readonly count: number
      /** Opens the picker frame for this page frame; absent when there is nothing to list. */
      readonly ticket?: string
    }
  | { readonly state: Exclude<VaultGate, 'unlocked'> }

/** The worker's answer passed on to the top page. */
export function parseMatches(v: unknown): InlineMatches | null {
  if (typeof v !== 'object' || v === null) {
    return null
  }
  const o = v as Record<string, unknown>
  if (o.state !== 'ready') {
    return typeof o.state === 'string' ? { state: o.state as Exclude<VaultGate, 'unlocked'> } : null
  }
  const { site, count, ticket } = o
  if (typeof site !== 'string' || typeof count !== 'number') {
    return null
  }
  return typeof ticket === 'string' && TICKET.test(ticket)
    ? { state: 'ready', site, count, ticket }
    : { state: 'ready', site, count }
}
