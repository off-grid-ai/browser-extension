// The stub vault's password audit, the way OGAD's Watchtower-style report computes it.
//
// Only logins carry passwords, so only logins are audited. A login is flagged when its
// password is weak (strength score 0-1), shared with another login, or unchanged for more
// than a year. The score is the share of logins with no flag, 0-100.

import { strength } from '../../../integration-tests/fixtures/vault/strength'
import type { LoginEntry } from './stub-vault-data'

export const OLD_AFTER_MS = 365 * 86_400_000
/** Strength scores at or below this count as weak ("Very weak", "Weak"). */
export const WEAK_MAX_SCORE = 1

export interface AuditReport {
  readonly weak: string[]
  readonly reused: string[][]
  readonly old: string[]
  readonly score: number
}

/** Groups of uuids sharing one non-empty password; only groups of two or more. */
export function reusedGroups(logins: readonly LoginEntry[]): string[][] {
  const byPassword = new Map<string, string[]>()
  for (const e of logins) {
    if (e.item.password === '') {
      continue
    }
    const group = byPassword.get(e.item.password) ?? []
    group.push(e.uuid)
    byPassword.set(e.item.password, group)
  }
  return [...byPassword.values()].filter((g) => g.length >= 2)
}

export function auditLogins(logins: readonly LoginEntry[], now: number): AuditReport {
  const weak = logins
    .filter((e) => e.item.password !== '' && strength(e.item.password).score <= WEAK_MAX_SCORE)
    .map((e) => e.uuid)
  const reused = reusedGroups(logins)
  const old = logins.filter((e) => now - e.updatedAt > OLD_AFTER_MS).map((e) => e.uuid)
  const flagged = new Set([...weak, ...reused.flat(), ...old])
  const score =
    logins.length === 0 ? 100 : Math.round((100 * (logins.length - flagged.size)) / logins.length)
  return { weak, reused, old, score }
}
