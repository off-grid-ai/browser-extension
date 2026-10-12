// The in-field vault, LastPass-style: a key icon inside sign-in fields and, on focus or a
// click, the saved logins for this site. Picking one fills it. On a new-password field the
// menu suggests a strong password instead (./inline-suggest.ts).
//
// What keeps this safe on a hostile page:
//   - The UI is a closed shadow root: the page cannot read the usernames listed or restyle it.
//   - A pick counts only if the click is real (isTrusted). A script on the page can't fake
//     one, and the safety gate re-checks it at fill time.
//   - The site is never sent: the worker uses the browser's own record of this frame, and the
//     desktop re-checks it before revealing a password.
// A shell (excluded from coverage): which fields, the wording and the geometry are
// shared/inline, all tested.

import browser from 'webextension-polyfill'
import { newPasswordFields, signInFields } from '@shared/inline/anchors'
import { filterAccounts, type InlineMatches } from '@shared/inline/contracts'
import { iconRect, listRect, noticeFor, type Rect } from '@shared/inline/view-model'
import { envelope } from '@shared/messaging/contracts'
import { createInlineView, type InlineView, type ListContent } from './inline-view'
import { createSuggester } from './inline-suggest'

const CACHE_MS = 15_000
const LIST_HEIGHT = 260
const NO_ANSWER = 'Could not fill here. Use Fill in the Off Grid AI panel.'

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

  const render = async (open: boolean, fresh = false) => {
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
    const shown = m.state === 'ready' ? filterAccounts(m.accounts, active.value) : []
    const content: ListContent = shown.length ? { accounts: shown } : (noticeFor(m) ?? { text: '' })
    view.showList(at, content)
  }

  openMenu = () => {
    // Only the field the user is in: never a field focused earlier and left.
    if (!lastField || lastField !== document.activeElement || !fields.has(lastField)) {
      return false
    }
    active = lastField
    dismissed = false
    void render(true, true)
    return true
  }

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
        void render(!view?.listOpen(), true)
      }
    },
    onPick: (account, e) => {
      if (!e.isTrusted) {
        return
      }
      view?.hideList()
      const at = active ? listRect(rectOf(active), window.innerHeight, LIST_HEIGHT) : null
      // A refused fill says why, in place, instead of the list just closing.
      void ask<{ ok: boolean; reason?: string }>({
        type: 'inline.fill',
        uuid: account.uuid,
        isTrusted: true
      }).then((r) => {
        // Never close silently: no answer at all says so too.
        if (at && (!r || !r.ok)) {
          view?.showList(at, { text: r?.reason ?? NO_ANSWER })
        }
      })
    },
    onUnlock: (e) => {
      if (e.isTrusted) {
        void ask({ type: 'inline.unlock' })
        view?.hideList()
        cached = null
      }
    },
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
  document.addEventListener(
    'focusin',
    (e) => {
      const target = e.target as HTMLInputElement
      if (!fields.has(target)) {
        return
      }
      active = target
      lastField = target
      if (newFields.has(target)) {
        void render(!dismissed)
        return
      }
      void matches().then((m) => {
        const useful = m?.state === 'ready' ? m.accounts.length > 0 : m?.state === 'locked'
        void render(Boolean(useful) && !dismissed)
      })
    },
    true
  )
  document.addEventListener(
    'focusout',
    (e) => {
      // The button shows only while its field has focus or its menu is open.
      if (e.target === active && !view?.owns(e.relatedTarget)) {
        putAway()
      }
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
  // Type to filter.
  document.addEventListener(
    'input',
    (e) => {
      const field = active
      if (!field || e.target !== field || !view?.listOpen()) {
        return
      }
      // Typing a password of their own puts the suggestion away; elsewhere it filters.
      if (newFields.has(field)) {
        if (e.isTrusted) {
          view.hideList()
        }
      } else {
        void render(true)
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
