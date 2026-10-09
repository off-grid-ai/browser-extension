// Origin matching for autofill: docs/VAULT_AUTOFILL.md §6, exactly.
//
//   Exact origin match                -> offer, rank 0
//   Same eTLD+1, different subdomain  -> offer, rank 1
//   Different eTLD+1                  -> never, no override
//   IP address origin                 -> exact match only
//   http:// (non-localhost)           -> never
//
// eTLD+1 comes from `tldts`, whose Public Suffix List is bundled at build time and never
// fetched. Private suffixes (github.io, blogspot.com, ...) are ON, so `a.github.io` and
// `b.github.io` are different owners. String arithmetic (endsWith, last two labels) is
// exactly the bug this module exists to avoid.
//
// This is the extension's copy, a UI convenience. The desktop re-checks on `reveal` and is
// the authority.

import { getDomain, parse } from 'tldts'

const PSL_OPTIONS = { allowPrivateDomains: true } as const

export type MatchRank = 0 | 1

interface ParsedOrigin {
  readonly origin: string
  readonly protocol: 'http:' | 'https:'
  readonly hostname: string
  /** Registrable domain (eTLD+1), or null for IPs, localhost and bare public suffixes. */
  readonly site: string | null
  readonly isIp: boolean
}

/** True for localhost, *.localhost, 127.0.0.0/8 and [::1]. */
export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  return (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) ||
    h === '[::1]'
  )
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

/** Parse an http(s) URL into the pieces matching needs. Null for any other scheme. */
export function parseOrigin(raw: string): ParsedOrigin | null {
  const u = parseUrl(raw)
  if (u === null || (u.protocol !== 'https:' && u.protocol !== 'http:') || u.hostname === '') {
    return null
  }
  const info = parse(u.hostname, PSL_OPTIONS)
  const isIp = info.isIp === true
  return {
    origin: u.origin,
    protocol: u.protocol,
    hostname: u.hostname,
    site: isIp ? null : getDomain(u.hostname, PSL_OPTIONS),
    isIp
  }
}

/** Stored entry URLs may lack a scheme ("example.com/login"). Assume https for those. */
function parseEntryUrl(raw: string): ParsedOrigin | null {
  const trimmed = raw.trim()
  if (trimmed === '') {
    return null
  }
  return parseOrigin(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
}

/**
 * §5 rule 6 / §6 row 5: may we fill on this page at all? https always; http only on
 * loopback. Every other scheme (file:, data:, chrome:, about:) never.
 */
export function isFillableUrl(pageUrl: string): boolean {
  const p = parseOrigin(pageUrl)
  if (p === null) {
    return false
  }
  return p.protocol === 'https:' || isLoopbackHost(p.hostname)
}

/** Same eTLD+1, or the same origin when there is no eTLD+1 (IPs, localhost). */
export function isSameSite(a: string, b: string): boolean {
  const pa = parseOrigin(a)
  const pb = parseOrigin(b)
  if (pa === null || pb === null) {
    return false
  }
  if (pa.origin === pb.origin) {
    return true
  }
  return pa.site !== null && pa.site === pb.site
}

/** Rank one stored URL against the page. Null = never offer. */
export function matchRank(pageUrl: string, entryUrl: string): MatchRank | null {
  if (!isFillableUrl(pageUrl)) {
    return null
  }
  const page = parseOrigin(pageUrl)
  const entry = parseEntryUrl(entryUrl)
  if (page === null || entry === null) {
    return null
  }
  if (page.origin === entry.origin) {
    return 0
  }
  if (page.isIp || entry.isIp || page.site === null) {
    return null
  }
  return page.site === entry.site ? 1 : null
}

export interface HasUrls {
  readonly urls: readonly string[]
}

export interface RankedMatch<T> {
  readonly entry: T
  readonly rank: MatchRank
}

/** Best rank across an entry's URLs, or null if none match. */
export function bestRank(pageUrl: string, urls: readonly string[]): MatchRank | null {
  let best: MatchRank | null = null
  for (const u of urls) {
    const r = matchRank(pageUrl, u)
    if (r === 0) {
      return 0
    }
    if (r !== null) {
      best = r
    }
  }
  return best
}

/**
 * Entries that may be offered on `pageUrl`, exact-origin matches first. Stable within a
 * rank, so the caller's order (e.g. most recently used) survives.
 */
export function rankMatches<T extends HasUrls>(
  pageUrl: string,
  entries: readonly T[]
): RankedMatch<T>[] {
  const out: RankedMatch<T>[] = []
  for (const entry of entries) {
    const rank = bestRank(pageUrl, entry.urls)
    if (rank !== null) {
      out.push({ entry, rank })
    }
  }
  return out.sort((a, b) => a.rank - b.rank)
}

/** Canonical origin string for a page, for `match`/`reveal` frames. Null if unfillable. */
export function originForRequest(pageUrl: string): string | null {
  return isFillableUrl(pageUrl) ? (parseOrigin(pageUrl)?.origin ?? null) : null
}
