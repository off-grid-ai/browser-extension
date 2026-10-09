// Stops a small model from repeating an action that changed nothing.
//
// The desktop's web loop skips the same action on an unchanged page and gives up after a
// few tries with no progress (browser-playwright-task.ts). Here "unchanged" means no newer
// read_page result has differed since the action ran: a fresh snapshot that differs clears
// the record, because the same click on a new page is a new action.

import type { AgentAction } from './tools'

/** Reading and scrolling are safe to repeat; everything else acts on the page or the desktop. */
const REPEATABLE: ReadonlySet<AgentAction['tool']> = new Set([
  'read_page',
  'scroll',
  'search_chats'
])

/** After this many refused repeats the run stops and summarises instead. */
export const MAX_REPEATS = 2

export const REPEAT_REFUSED =
  'Skipped: you already did exactly this and the page has not changed since. Do something different, or answer the user.'

export class RepeatGuard {
  private page: string | null = null
  private readonly done = new Set<string>()
  private refused = 0

  /** A new snapshot: if the page changed, earlier actions may be worth doing again. */
  observe(pageText: string): void {
    if (pageText !== this.page) {
      this.page = pageText
      this.done.clear()
    }
  }

  /** True when this action already ran on the current page; counts the refusal. */
  refuse(action: AgentAction): boolean {
    if (REPEATABLE.has(action.tool) || !this.done.has(JSON.stringify(action))) {
      return false
    }
    this.refused++
    return true
  }

  record(action: AgentAction): void {
    if (!REPEATABLE.has(action.tool)) {
      this.done.add(JSON.stringify(action))
    }
  }

  get stuck(): boolean {
    return this.refused >= MAX_REPEATS
  }
}
