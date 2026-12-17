// URL safety and same-site checks for autofill. Desktop owns credential matching.

import { getDomain, parse } from './psl'

const PSL_OPTIONS = { allowPrivateDomains: true } as const

interface ParsedOrigin {
  readonly origin: string
  readonly protocol: 'http:' | 'https:'
  readonly hostname: string
  /** Registrable domain (eTLD+1), or null for IPs, localhost and bare public suffixes. */
  readonly site: string | null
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

/** The host of an https address, else null. Needs no site list, so it answers before that loads. */
export function httpsHost(raw: string): string | null {
  const u = parseUrl(raw)
  return u?.protocol === 'https:' && u.hostname !== '' ? u.hostname : null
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
    site: isIp ? null : getDomain(u.hostname, PSL_OPTIONS)
  }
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

/** Canonical origin string for a page, for `match`/`reveal` frames. Null if unfillable. */
export function originForRequest(pageUrl: string): string | null {
  return isFillableUrl(pageUrl) ? (parseOrigin(pageUrl)?.origin ?? null) : null
}
