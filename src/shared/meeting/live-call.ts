// Is a call live in this browser? Pure, so the rules test without a browser.
//
// A Meet, Teams or Zoom call page keeps its address on the lobby and the "you left" pages, so the
// address alone would start a recording before the call and keep it going after. A call that is
// live makes sound: a call tab counts while it has been audible within AUDIBLE_WINDOW_MS. Only the
// platform leaves this browser, never the address or the title.

export type MeetingPlatform = 'meet' | 'teams' | 'zoom'

/** Silence this long ends the call here; Desktop then warns and stops a recording it started. */
export const AUDIBLE_WINDOW_MS = 5 * 60_000

export interface CallTab {
  readonly id: number
  readonly url: string
  readonly audible: boolean
}

/** The platform a tab's address belongs to, when it is a call (not the product's home page). */
export function callPlatform(url: string): MeetingPlatform | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') {
    return null
  }
  const host = parsed.hostname
  const path = parsed.pathname
  if (host === 'meet.google.com' && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\b/.test(path)) {
    return 'meet'
  }
  if (
    (host === 'teams.microsoft.com' ||
      host === 'teams.live.com' ||
      host === 'teams.cloud.microsoft') &&
    /meetup-join|\/call|\/v2\//.test(`${path}${parsed.hash}`)
  ) {
    return 'teams'
  }
  if ((host === 'zoom.us' || host.endsWith('.zoom.us')) && /^\/(wc|j)\//.test(path)) {
    return 'zoom'
  }
  return null
}

/**
 * Remembers when each call tab last made sound, and answers which call is live now.
 * Fed every tab on each look; a tab that is gone, or left the call, is forgotten.
 */
export function createCallWatch() {
  const lastAudible = new Map<number, number>()
  return {
    live(tabs: readonly CallTab[], now: number): MeetingPlatform | null {
      const open = new Set<number>()
      let live: MeetingPlatform | null = null
      for (const tab of tabs) {
        const platform = callPlatform(tab.url)
        if (!platform) {
          continue
        }
        open.add(tab.id)
        if (tab.audible) {
          lastAudible.set(tab.id, now)
        }
        const heard = lastAudible.get(tab.id)
        if (heard !== undefined && now - heard < AUDIBLE_WINDOW_MS) {
          live ??= platform
        }
      }
      for (const id of [...lastAudible.keys()]) {
        if (!open.has(id)) {
          lastAudible.delete(id)
        }
      }
      return live
    }
  }
}
