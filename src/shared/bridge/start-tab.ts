// The tab this browser offers the desktop for the web task it is about to ask for: the chat's
// tab, so the task works where the user is. Mirrors the desktop's browser-start-tab.ts. Pure.
//
// The desktop can take that one tab (socket op tab.adopt), once, within a minute. No other tab
// of the user's is ever reachable: the fence in socket-client.ts refuses any tab not offered.

export const START_TAB_TTL_MS = 60_000

export interface TabOffer {
  offer(tabId: number): void
  /** True, once, when this tab was offered and the offer has not lapsed. */
  take(tabId: number): boolean
}

/** Each chat offers its own tab, so two tasks starting together never take each other's. */
export function createTabOffer(now: () => number): TabOffer {
  const waiting = new Map<number, number>()
  return {
    offer: (tabId) => void waiting.set(tabId, now()),
    take(tabId) {
      const at = waiting.get(tabId)
      waiting.delete(tabId)
      return at !== undefined && now() - at <= START_TAB_TTL_MS
    }
  }
}
