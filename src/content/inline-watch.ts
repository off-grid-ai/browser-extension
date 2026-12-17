// What the in-field vault listens to on a page, and its line to the worker. A shell (excluded from
// coverage), like inline.ts, which decides what each of these means.

import browser from 'webextension-polyfill'
import type { InlineMatches } from '@shared/inline/matches'
import type { PickerKind } from '@shared/inline/picker'
import { envelope } from '@shared/messaging/contracts'

const CACHE_MS = 15_000

export async function ask<T>(payload: unknown): Promise<T | null> {
  try {
    const reply = (await browser.runtime.sendMessage(envelope(payload))) as { payload?: T }
    return reply?.payload ?? null
  } catch {
    return null
  }
}

/** How many saved logins or cards there are for this frame, asked again once the answer is old. */
export function createMatchCache(
  send: typeof ask
): (kind: PickerKind, fresh: boolean) => Promise<InlineMatches | null> {
  const cached: Partial<Record<PickerKind, { at: number; value: InlineMatches }>> = {}
  return async (kind, fresh) => {
    const held = cached[kind]
    if (!fresh && held && Date.now() - held.at < CACHE_MS) {
      return held.value
    }
    const value = await send<InlineMatches>(
      kind === 'card' ? { type: 'inline.cards', show: false } : { type: 'inline.matches' }
    )
    delete cached[kind]
    if (value) {
      cached[kind] = { at: Date.now(), value }
    }
    return value
  }
}

/** ArrowDown moves into the open menu, so it works without a mouse. `act` says whether it did. */
export function onArrowDown(act: (field: EventTarget | null) => boolean): void {
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'ArrowDown' && act(e.target)) {
        e.preventDefault()
      }
    },
    true
  )
}

/**
 * Focus left a field. Focus moving into the picker frame may name no target, so `left` runs once it
 * has landed.
 */
export function onFocusLeft(on: {
  leaving(field: EventTarget | null, to: EventTarget | null): boolean
  left(field: EventTarget | null): void
}): void {
  document.addEventListener(
    'focusout',
    (e) => {
      const field = e.target
      if (on.leaving(field, e.relatedTarget)) {
        window.setTimeout(() => on.left(field), 0)
      }
    },
    true
  )
}

export function onSubmit(act: (form: HTMLFormElement) => void): void {
  document.addEventListener(
    'submit',
    (e) => {
      if (e.target instanceof HTMLFormElement) {
        act(e.target)
      }
    },
    true
  )
}

/** The person's own typing, never a script's. */
export function onTyped(act: (field: EventTarget | null) => void): void {
  document.addEventListener('input', (e) => e.isTrusted && act(e.target), true)
}

/** Follow the page: scrolling and resizing, fields that hide, and boxes that come and go. */
export function watchPage(on: { follow(): void; changed(): void; rescan(): void }): void {
  window.addEventListener('scroll', on.follow, { capture: true, passive: true })
  window.addEventListener('resize', on.follow, { passive: true })
  let pending = 0
  new MutationObserver((changes) => {
    on.changed()
    if (changes.some((c) => c.type === 'childList')) {
      window.clearTimeout(pending)
      pending = window.setTimeout(on.rescan, 300)
    }
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style', 'class', 'hidden', 'open', 'aria-hidden']
  })
}
