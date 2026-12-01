// The one button on an in-field vault notice: unlock or set up in Desktop, open Desktop, open
// the panel, or check again. A step done in Desktop keeps the menu open, says it is waiting,
// and shows what the vault says once its state changes. A shell: which step each state gets
// and its words are shared/inline/view-model.ts and shared/vault/gate.ts, both tested.

import { followsDesktop, type NoticeAction, type Rect } from '@shared/inline/view-model'
import { WAITING_FOR_DESKTOP_COPY } from '@shared/vault/copy'
import { OPEN_APP_URL } from '@shared/desktop/open-app'
import { waitForUnlock } from '@shared/vault/wait-unlock'
import type { InlineView } from './inline-view'

export interface NoticeStepDeps {
  ask(payload: unknown): Promise<unknown>
  view(): InlineView | null
  /** The vault's state for this frame, asked fresh. */
  state(): Promise<string | undefined>
  /** Where the menu sits under the field the person is in; null when there is none. */
  anchor(): Rect | null
  /** Draw the menu again from a fresh answer. */
  rerender(): void
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, ms))

export function createNoticeSteps(deps: NoticeStepDeps) {
  let following = 0

  /** Gives up when the menu closes, or with the panel's own wait (shared/vault/wait-unlock.ts). */
  const followDesktop = async (before: string | undefined) => {
    const run = ++following
    const at = deps.anchor()
    const view = deps.view()
    if (!at || !view) {
      return
    }
    view.showList(at, { text: WAITING_FOR_DESKTOP_COPY })
    const live = () => run === following && Boolean(deps.view()?.listOpen())
    await waitForUnlock({
      gate: async () => ((await deps.state()) === before ? 'waiting' : 'unlocked'),
      sleep: pause,
      stopped: () => !live(),
      now: Date.now
    })
    if (live()) {
      deps.rerender()
    }
  }

  return {
    act(action: NoticeAction, e: MouseEvent): void {
      if (!e.isTrusted) {
        return
      }
      if (action === 'open-panel' || action === 'pair') {
        void deps.ask({ type: 'inline.openVault', isTrusted: true })
        deps.view()?.hideList()
        return
      }
      if (!followsDesktop(action)) {
        deps.rerender()
        return
      }
      void deps.state().then((before) => {
        if (action === 'open-desktop') {
          deps.view()?.follow(OPEN_APP_URL)
        } else {
          void deps.ask({ type: 'inline.unlock' })
        }
        void followDesktop(before)
      })
    }
  }
}
