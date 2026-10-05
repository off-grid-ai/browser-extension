// The tab this browser offers the desktop for the web task it is about to ask for: the chat's
// tab, so the task works where the user is. Mirrors the desktop's browser-start-tab.ts. Pure.
//
// The desktop can take that one tab (socket op tab.adopt), once, within a minute. No other tab
// of the user's is ever reachable: the fence in socket-client.ts refuses any tab not offered.

export const START_TAB_TTL_MS = 60_000

export interface TabOffer {
  offer(tabId: number): void
  /** The offered tab, taken once; null when none is waiting. */
  take(): number | null
}

export function createTabOffer(now: () => number): TabOffer {
  let waiting: { tabId: number; at: number } | null = null
  return {
    offer: (tabId) => void (waiting = { tabId, at: now() }),
    take() {
      const offer = waiting
      waiting = null
      return offer && now() - offer.at <= START_TAB_TTL_MS ? offer.tabId : null
    }
  }
}
