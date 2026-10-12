// The tab this browser offers the desktop for a web task it asks for: the chat's tab, so the
// task works where the user is. Mirrors the desktop's browser-start-tab.ts. Pure.
//
// The desktop can take that one tab (socket op tab.adopt, naming the task), once per task. No other tab of the
// user's is ever reachable: the fence in socket-client.ts refuses any tab not offered.
//
// An offer belongs to one task. It is made before the desktop answers tools.run, bound to the
// task id that answer carries, and lasts as long as the task: a task can queue and plan for
// minutes before it adopts the tab. It ends when the task adopts the tab, ends or is stopped.
// Two tasks on one tab each have their own offer. An offer the desktop never answered with a task
// id lapses after a minute, so it never reaches a later task.

export const START_TAB_TTL_MS = 60_000
/** Offers kept at most; the oldest go first. A chat makes one per task it hands over. */
const MAX_OFFERS = 32

export interface OfferHandle {
  /** The task the desktop started for this offer (tools.run's taskId). */
  bind(taskId: string): void
  /** The task ended or was stopped: its tab can no longer be adopted. */
  release(): void
}

export interface TabOffer {
  offer(tabId: number): OfferHandle
  /** Pending offers keep the browser link available after a view detaches. */
  pending(): boolean
  /**
   * True, once, when this tab was offered for this task. Without a task id (a desktop that does
   * not send one), only an offer made within the last minute counts, as before.
   */
  take(tabId: number, taskId?: string): boolean
}

interface Offer {
  readonly tabId: number
  readonly at: number
  taskId?: string
}

export function createTabOffer(now: () => number): TabOffer {
  let offers: Offer[] = []
  const fresh = (o: Offer) => now() - o.at <= START_TAB_TTL_MS
  const drop = (o: Offer) => {
    offers = offers.filter((x) => x !== o)
  }
  const find = (tabId: number, taskId?: string): Offer | undefined => {
    const onTab = offers.filter((o) => o.tabId === tabId)
    if (taskId === undefined) {
      return onTab.find(fresh)
    }
    // Its own offer, else one still waiting for its task id (the adopt came first).
    return (
      onTab.find((o) => o.taskId === taskId) ??
      onTab.find((o) => o.taskId === undefined && fresh(o))
    )
  }
  return {
    pending: () => offers.some((o) => o.taskId !== undefined || fresh(o)),
    offer(tabId) {
      const o: Offer = { tabId, at: now() }
      offers = [...offers, o].slice(-MAX_OFFERS)
      return {
        bind: (taskId) => {
          if (offers.includes(o)) {
            o.taskId = taskId
          }
        },
        release: () => drop(o)
      }
    },
    take(tabId, taskId) {
      const o = find(tabId, taskId)
      if (o) {
        drop(o)
      }
      return o !== undefined
    }
  }
}
