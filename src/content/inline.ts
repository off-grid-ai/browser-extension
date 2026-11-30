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
import { newPasswordFields, signInFields } from '@shared/inline/anchors'
import type { InlineMatches } from '@shared/inline/contracts'
import { PICKER_PATH } from '@shared/inline/picker'
import { iconRect, listRect, noticeFor, type Rect } from '@shared/inline/view-model'
import { fillRefusalText } from '@shared/vault/copy'
import { envelope } from '@shared/messaging/contracts'
import { createInlineView, type InlineView, type ListContent } from './inline-view'
import { createSuggester } from './inline-suggest'
import { createNoticeSteps } from './inline-notice'
import { loadPsl } from './psl-lazy'

const CACHE_MS = 15_000
const LIST_HEIGHT = 260
/** The picker at its tallest: search row, a scrolling list and the footer. */
const PICKER_HEIGHT = 330

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/** A field the person can see: still on the page, not hidden, faded out or collapsed. */
const onScreen = (el: HTMLInputElement): boolean =>
  el.isConnected &&
  (typeof el.checkVisibility !== 'function' ||
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))

async function ask<T>(payload: unknown): Promise<T | null> {
  try {
    const reply = (await browser.runtime.sendMessage(envelope(payload))) as { payload?: T }
    return reply?.payload ?? null
  } catch {
    return null
  }
}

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
/** The fill was refused: say why under the field instead of closing silently. */
export const inlineFillRefused = (reason: string | undefined): void => aroundFill.refused(reason)

export function startInlineVault(): void {
  let fields = new Set<HTMLInputElement>()
  /** New-password and confirm boxes: the menu suggests a password there. */
  let newFields = new Set<HTMLInputElement>()
  let active: HTMLInputElement | null = null
  let cached: { at: number; value: InlineMatches } | null = null
  let dismissed = false
  let view: InlineView | null = null

  const matches = async (fresh = false): Promise<InlineMatches | null> => {
    if (!fresh && cached && Date.now() - cached.at < CACHE_MS) {
      return cached.value
    }
    const value = await ask<InlineMatches>({ type: 'inline.matches' })
    cached = value ? { at: Date.now(), value } : null
    return value
  }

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
    const content: ListContent = noticeFor(m) ?? { text: '' }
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
    anchor: () => (active ? listRect(rectOf(active), window.innerHeight, LIST_HEIGHT) : null),
    rerender: () => void render(true, true, true)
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
      // Focus first: removing a frame that holds focus drops it to the page body afterwards.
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
    fields = new Set([...signInFields(root), ...newFields])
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
  document.addEventListener(
    'focusout',
    (e) => {
      // The button shows only while its field has focus or its menu is open. Focus moving into
      // the picker frame may name no target, so where it went is checked once it has landed.
      const field = e.target
      if (field !== active || view?.owns(e.relatedTarget)) {
        return
      }
      window.setTimeout(() => {
        if (active === field && document.activeElement !== field && !view?.hasFocus()) {
          putAway()
        }
      }, 0)
    },
    true
  )
  // ArrowDown from the field moves into the open menu, so it works without a mouse.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.target === active && e.key === 'ArrowDown' && view?.listOpen()) {
        e.preventDefault()
        view.focusFirst()
      }
    },
    true
  )
  // A generated password submitted: offer to save it.
  document.addEventListener(
    'submit',
    (e) => {
      if (e.target instanceof HTMLFormElement) {
        suggester.onSubmit(e.target)
      }
    },
    true
  )
  // Typing into the page's own field means the person is entering it themselves: the
  // suggestion or the picker steps aside. The picker has its own search box for filtering.
  document.addEventListener(
    'input',
    (e) => {
      if (active && e.target === active && e.isTrusted && view?.listOpen()) {
        view.hideList()
      }
    },
    true
  )
  // Follow the field as the page scrolls or resizes.
  const follow = () => {
    if (active && view) {
      void render(view.listOpen())
    }
  }
  window.addEventListener('scroll', follow, { capture: true, passive: true })
  window.addEventListener('resize', follow, { passive: true })

  rescan()
  // Injected after load (no all-sites access): the person may already be in the field.
  focused(document.activeElement)
  suggester.showPending()
  let pending = 0
  new MutationObserver((changes) => {
    // A box that hides or fades by style or class takes the button with it at once.
    if (active && !onScreen(active)) {
      putAway()
    }
    if (changes.some((c) => c.type === 'childList')) {
      window.clearTimeout(pending)
      pending = window.setTimeout(rescan, 300)
    }
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'hidden', 'open', 'aria-hidden']
  })
}
