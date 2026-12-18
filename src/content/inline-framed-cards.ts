// The saved cards for a card box inside a card processor's frame (Stripe and its like). That frame is
// only as big as its box, so the page around it draws the list, under the frame. A shell (excluded
// from coverage): which frames count is shared/autofill/safety.ts, tested. The page's own script
// learns nothing: the list is the same closed picker as for a login.

import browser from 'webextension-polyfill'
import { PICKER_PATH } from '@shared/inline/picker'
import type { InlineMatches } from '@shared/inline/matches'
import { listRect, noticeFor, type Rect } from '@shared/inline/view-model'
import type { InlineView } from './inline-view'

export const LIST_HEIGHT = 260
/** The picker at its tallest: search row, a scrolling list and the footer. */
export const PICKER_HEIGHT = 330

export const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

export interface FramedCards {
  /** The worker's word that a card box in a frame here has focus, or that the list goes (null). */
  show(found: InlineMatches | null): void
  /** The frame the list hangs under, while it does. */
  anchor(): Element | null
  /** Draw the list again where the frame is now. False when none is open. */
  redraw(fresh: boolean): boolean
  /** The list was closed. */
  drop(): void
}

export function createFramedCards(deps: {
  view(): InlineView | null
  cards(fresh: boolean): Promise<InlineMatches | null>
  shown(): void
}): FramedCards {
  let frame: Element | null = null

  const draw = (found: InlineMatches | null) => {
    const view = deps.view()
    if (!frame || !view || !found) {
      view?.hideList()
      return
    }
    const notice = noticeFor(found, 'card')
    if (found.state === 'ready' && found.ticket) {
      view.showList(listRect(rectOf(frame), window.innerHeight, PICKER_HEIGHT), {
        picker: `${browser.runtime.getURL(PICKER_PATH)}#${found.ticket}`
      })
    } else if (notice) {
      view.showList(listRect(rectOf(frame), window.innerHeight, LIST_HEIGHT), notice)
    }
  }

  // Focus back in the page itself: the person left the processor's frame.
  window.addEventListener('focus', () => {
    window.setTimeout(() => {
      if (frame && document.activeElement !== frame && !deps.view()?.hasFocus()) {
        frame = null
        deps.view()?.hideList()
      }
    }, 0)
  })

  return {
    show: (found) => {
      // The frame with focus is the document's active element.
      const focus = document.activeElement
      frame = found && focus?.tagName === 'IFRAME' ? focus : null
      if (frame) {
        deps.shown()
      }
      draw(found)
    },
    anchor: () => frame,
    redraw: (fresh) => {
      if (!frame) {
        return false
      }
      void deps.cards(fresh).then(draw)
      return true
    },
    drop: () => {
      frame = null
    }
  }
}
