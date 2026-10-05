// The in-field vault, LastPass-style: a key icon inside sign-in fields and, on focus or a
// click, the saved logins for this site. Picking one fills it.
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
import { signInFields } from '@shared/inline/anchors'
import { filterAccounts, type InlineMatches } from '@shared/inline/contracts'
import { iconRect, listRect, noticeFor, type Rect } from '@shared/inline/view-model'
import { envelope } from '@shared/messaging/contracts'
import { createInlineView, type InlineView } from './inline-view'

const CACHE_MS = 15_000
const LIST_HEIGHT = 260
const NO_ANSWER = 'Could not fill here. Use Fill in the Off Grid AI panel.'

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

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

export function startInlineVault(): void {
  let fields = new Set<HTMLInputElement>()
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

  const render = async (open: boolean, fresh = false) => {
    if (!active || !view) {
      return
    }
    view.showIcon(iconRect(rectOf(active)))
    if (!open) {
      view.hideList()
      return
    }
    const m = await matches(fresh)
    if (!m || !active) {
      return
    }
    const at = listRect(rectOf(active), window.innerHeight, LIST_HEIGHT)
    const shown = m.state === 'ready' ? filterAccounts(m.accounts, active.value) : []
    view.showList(at, shown.length ? { accounts: shown } : (noticeFor(m) ?? { text: '' }))
  }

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
    }
  })

  const rescan = () => {
    fields = new Set(signInFields(document.body ?? document))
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
      if (e.target === active && !view?.owns(e.relatedTarget)) {
        view?.hideList()
      }
    },
    true
  )
  // Type to filter.
  document.addEventListener(
    'input',
    (e) => {
      if (e.target === active && view?.listOpen()) {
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
  let pending = 0
  new MutationObserver(() => {
    window.clearTimeout(pending)
    pending = window.setTimeout(rescan, 300)
  }).observe(document.documentElement, { childList: true, subtree: true })
}
