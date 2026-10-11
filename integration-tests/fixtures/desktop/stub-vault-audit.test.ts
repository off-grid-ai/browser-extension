import { describe, expect, it } from 'vitest'
import { OLD_AFTER_MS, auditLogins, reusedGroups } from './stub-vault-audit'
import type { LoginEntry } from './stub-vault-data'

const NOW = Date.UTC(2026, 9, 4)
const STRONG = 'Vq7#tR2!mZp9$Lx4@Wd8'

function login(uuid: string, password: string, updatedAt = NOW): LoginEntry {
  return {
    uuid,
    updatedAt,
    item: { kind: 'login', title: uuid, urls: [], username: 'u', password }
  }
}

describe('auditLogins', () => {
  it('scores an empty vault 100', () => {
    expect(auditLogins([], NOW)).toEqual({ weak: [], reused: [], old: [], score: 100 })
  })

  it('scores a vault of strong, unique, fresh passwords 100', () => {
    const r = auditLogins([login('a', STRONG), login('b', `${STRONG}x`)], NOW)
    expect(r).toEqual({ weak: [], reused: [], old: [], score: 100 })
  })

  it('flags weak, reused and old, counting each login once', () => {
    const r = auditLogins(
      [
        login('weak', 'password'),
        login('r1', STRONG),
        login('r2', STRONG),
        login('old', `${STRONG}!`, NOW - OLD_AFTER_MS - 1),
        login('edge', `${STRONG}?`, NOW - OLD_AFTER_MS),
        login('ok', `${STRONG}#`)
      ],
      NOW
    )
    expect(r.weak).toEqual(['weak'])
    expect(r.reused).toEqual([['r1', 'r2']])
    expect(r.old).toEqual(['old'])
    // 4 flagged of 6.
    expect(r.score).toBe(33)
  })

  it('ignores empty passwords for weak and reused', () => {
    const logins = [login('a', ''), login('b', '')]
    expect(reusedGroups(logins)).toEqual([])
    expect(auditLogins(logins, NOW)).toMatchObject({ weak: [], score: 100 })
  })
})
