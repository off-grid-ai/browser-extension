// The in-field vault, LastPass-style: a key icon inside sign-in fields and, on focus or a
// click, the saved logins for this site with a search box. Picking one fills it. On a
// new-password field the menu suggests a strong password instead (./inline-suggest.ts).
//
// What keeps this safe on a hostile page:
//   - The UI is a closed shadow root: the page cannot read it or restyle it.
//   - The saved logins and their search box are our extension page in a frame (src/picker):
//     this script never gets the usernames, and the page never hears the search typed.
//   - A pick counts only if the press is real (isTrusted). A script on the page can't fake
//     one, and the safety gate re-checks it at fill time.
//   - The site is never sent: the worker uses the browser's own record of this frame, and the
//     desktop re-checks it before revealing a password.
// A shell (excluded from coverage): which fields, the wording and the geometry are
// shared/inline, all tested.

import browser from 'webextension-polyfill'
import { cardFields, newPasswordFields, signInFields } from '@shared/inline/anchors'
import type { InlineMatches } from '@shared/inline/contracts'
import { PICKER_PATH, type PickerKind } from '@shared/inline/picker'
import { isPaymentFrame } from '@shared/autofill/safety'
import { iconRect, listRect, noticeFor } from '@shared/inline/view-model'
import { fillRefusalText } from '@shared/vault/copy'
import { createInlineView, type InlineView, type ListContent } from './inline-view'
import { createSuggester } from './inline-suggest'
import {
  createFramedCards,
  LIST_HEIGHT,
  PICKER_HEIGHT,
  rectOf,
  type FramedCards
} from './inline-framed-cards'
import { createNoticeSteps } from './inline-notice'
import { watchCardSubmits } from './inline-card-save'
import {
  ask,
  createMatchCache,
  onArrowDown,
  onFocusLeft,
  onSubmit,
  onTyped,
  watchPage
} from './inline-watch'
import { loadPsl } from './psl-lazy'

/** A field the person can see: still on the page, not hidden, faded out or collapsed. */
const onScreen = (el: HTMLInputElement): boolean =>
  el.isConnected &&
  (typeof el.checkVisibility !== 'function' ||
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))

/** The sign-in field the in-field list was last opened for. */
let lastField: HTMLInputElement | null = null
export const inlineTarget = (): HTMLInputElement | null => lastField
let openMenu = (): boolean => false
/** Open the account menu at the focused login field, for the fill shortcut. */
export const openInlineMenu = (): boolean => openMenu()
let aroundFill: { before(): void; refused(reason: string | undefined): void } = {
  before: () => undefined,
  refused: () => undefined
}
/**
 * A login picked in the picker frame is about to be filled. The picker goes first: it sits over
 * the form, and the fill gate rightly refuses a field something covers.
 */
export const beforeInlineFill = (): void => aroundFill.before()
let framed: FramedCards | null = null
/** A card box in a processor's frame here has focus (or lost it: null). See inline-framed-cards. */
export const showFramedCards = (found: InlineMatches | null): void => framed?.show(found)
/** The fill was refused: say why under the field instead of closing silently. */
export const inlineFillRefused = (reason: string | undefined): void => aroundFill.refused(reason)

export function startInlineVault(): void {
  let fields = new Set<HTMLInputElement>()
  /** New-password and confirm boxes: the menu suggests a password there. */
  let newFields = new Set<HTMLInputElement>()
  /** Card boxes of a payment form: the menu lists the saved cards there. */
  let cardInputs = new Set<HTMLInputElement>()
  let active: HTMLInputElement | null = null
  /** This document is a card processor's frame inside a page, the size of its boxes. */
  const boxFrame = window.top !== window && isPaymentFrame(location.href)
  let dismissed = false
  let view: InlineView | null = null

  const kindOf = (field: HTMLInputElement | null): PickerKind =>
    field && cardInputs.has(field) ? 'card' : 'login'

  const lists = createMatchCache(ask)
  const matches = (fresh = false, kind: PickerKind = kindOf(active)) => lists(kind, fresh)

  const putAway = () => {
    view?.hideList()
    view?.showIcon(null)
    active = null
  }

  /** `focus`: the person asked for the list (key icon, shortcut), so focus goes to its search. */
  const render = async (open: boolean, fresh = false, focus = false) => {
    if (!active || !view) {
      return
    }
    // A sign-in modal that closed or faded keeps its field: the button must not stay behind
    // where the field was, floating over the page.
    if (!onScreen(active)) {
      putAway()
      return
    }
    view.showIcon(iconRect(rectOf(active)))
    if (!open) {
      view.hideList()
      return
    }
    const at = listRect(rectOf(active), window.innerHeight, LIST_HEIGHT)
    if (newFields.has(active)) {
      view.showList(at, { suggest: suggester.content() })
      return
    }
    if (boxFrame) {
      // No room for a list in here: the page around this frame draws it.
      view.hideList()
      await ask({ type: 'inline.cards', show: true })
      return
    }
    const m = await matches(fresh)
    if (!m || !active) {
      return
    }
    if (m.state === 'ready' && m.ticket) {
      const tall = listRect(rectOf(active), window.innerHeight, PICKER_HEIGHT)
      view.showList(tall, { picker: `${browser.runtime.getURL(PICKER_PATH)}#${m.ticket}` })
      if (focus) {
        view.focusFirst()
      }
      return
    }
    const content: ListContent = noticeFor(m, kindOf(active)) ?? { text: '' }
    view.showList(at, content)
  }

  openMenu = () => {
    // Only the field the user is in: never a field focused earlier and left.
    if (!lastField || lastField !== document.activeElement || !fields.has(lastField)) {
      return false
    }
    active = lastField
    dismissed = false
    void render(true, true, true)
    return true
  }

  aroundFill = {
    before: () => {
      dismissed = true
      framed?.drop()
      // Focus first: removing a frame that holds focus drops it to the page body afterwards.
      active?.focus()
      view?.hideList()
    },
    refused: (reason) => {
      if (active && view) {
        const at = listRect(rectOf(active), window.innerHeight, LIST_HEIGHT)
        view.showList(at, { text: fillRefusalText(reason) })
      }
    }
  }

  const steps = createNoticeSteps({
    ask,
    view: () => view,
    state: async () => (await matches(true))?.state,
    anchor: () => {
      const at = active ?? framed?.anchor()
      return at ? listRect(rectOf(at), window.innerHeight, LIST_HEIGHT) : null
    },
    rerender: () => {
      if (!framed?.redraw(true)) {
        void render(true, true, true)
      }
    }
  })

  framed = createFramedCards({
    view: () => view,
    cards: (fresh) => matches(fresh, 'card'),
    shown: () => {
      active = null
      lastField = null
      view?.showIcon(null)
      // The fill gate's site list comes in now, ready for a pick.
      void loadPsl()
    }
  })

  const suggester = createSuggester({
    ask,
    view: () => view,
    rerender: () => void render(true),
    close: () => view?.hideList()
  })

  view = createInlineView({
    onIcon: (e) => {
      if (e.isTrusted) {
        dismissed = false
        const open = !view?.listOpen()
        void render(open, true, open)
      }
    },
    // Filled, Esc or closed in the picker: it stays shut until asked again.
    onPickerClose: (refocus) => {
      dismissed = true
      framed?.drop()
      if (refocus) {
        active?.focus()
      }
      view?.hideList()
    },
    onNotice: (action, e) => steps.act(action, e),
    onClose: () => {
      dismissed = true
      view?.hideList()
    },
    onSuggest: (action, e) => {
      if (active) {
        suggester.act(action, e, active)
      }
    },
    onEscape: () => {
      dismissed = true
      view?.hideList()
      active?.focus()
    },
    onLeave: (to) => {
      if (to !== active) {
        putAway()
      }
    }
  })

  const rescan = () => {
    const root = document.body ?? document
    newFields = new Set(newPasswordFields(root))
    cardInputs = new Set(cardFields(root, boxFrame))
    fields = new Set([...signInFields(root), ...newFields, ...cardInputs])
    if (active && (!fields.has(active) || !onScreen(active))) {
      putAway()
    }
  }

  // Open on focus when there is something useful to say; stay quiet otherwise.
  const focused = (target: EventTarget | null) => {
    if (!fields.has(target as HTMLInputElement)) {
      return
    }
    active = target as HTMLInputElement
    // A sign-in field has focus: the fill gate's site list comes in now, ready for a pick.
    void loadPsl()
    lastField = active
    if (newFields.has(active)) {
      void render(!dismissed)
      return
    }
    void matches().then((m) => {
      const useful = m?.state === 'ready' ? m.count > 0 : m?.state === 'locked'
      void render(Boolean(useful) && !dismissed)
    })
  }
  document.addEventListener('focusin', (e) => focused(e.target), true)
  // The button shows only while its field has focus or its menu is open.
  onFocusLeft({
    leaving: (field, to) => field === active && !view?.owns(to),
    left: (field) => {
      if (active === field && document.activeElement !== field && !view?.hasFocus()) {
        putAway()
      }
    }
  })
  onArrowDown((field) => {
    const open = field === active && Boolean(view?.listOpen())
    if (open) {
      view?.focusFirst()
    }
    return open
  })
  // A generated password submitted: offer to save it.
  onSubmit((form) => suggester.onSubmit(form))
  watchCardSubmits({ ask, showPending: () => suggester.showPending() })
  // Typing into the page's own field means the person is entering it themselves: the
  // suggestion or the picker steps aside. The picker has its own search box for filtering.
  onTyped((field) => {
    if (field !== active) {
      return
    }
    if (boxFrame) {
      void ask({ type: 'inline.cardsAway' })
    } else if (view?.listOpen()) {
      view.hideList()
    }
  })
  // Follow the field as the page scrolls or resizes.
  const follow = () => {
    if (active && view) {
      void render(view.listOpen())
    } else if (view?.listOpen()) {
      framed?.redraw(false)
    }
  }
  rescan()
  // Injected after load (no all-sites access): the person may already be in the field.
  focused(document.activeElement)
  suggester.showPending()
  watchPage({
    follow,
    changed: () => {
      // A box that hides or fades by style or class takes the button with it at once.
      if (active && !onScreen(active)) {
        putAway()
      }
    },
    rescan
  })
}
