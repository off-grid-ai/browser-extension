// The sites where the person turned Scribe off ("Not on this site" in the card). Stored as
// host names in browser.storage.local by the worker. Pure.

export const SCRIBE_OFF_SITES_KEY = 'offgrid.scribe.off-sites.v1'

const MAX_SITES = 500

export function parseOffSites(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((s): s is string => typeof s === 'string' && s.length <= 253).slice(0, MAX_SITES)
    : []
}

/** The site key for a frame's URL: its host name, or null for anything not http(s). */
export function siteKey(url: string): string | null {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? u.hostname : null
  } catch {
    return null
  }
}

export function isOff(sites: readonly string[], host: string): boolean {
  return sites.includes(host)
}

export function withSite(sites: readonly string[], host: string, off: boolean): string[] {
  const rest = sites.filter((s) => s !== host)
  return off ? [host, ...rest].slice(0, MAX_SITES) : rest
}
