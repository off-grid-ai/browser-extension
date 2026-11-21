// The suggested password on a new-password field, and the offer to save it after the form is
// submitted. Desktop generates the password over the worker's sealed vault bridge.
// The choices are shared/inline/suggest.ts, the offer rules shared/inline/save-offer.ts,
// the words shared/inline/view-model.ts, and the fill gate shared/autofill/fill.ts.

import browser from 'webextension-polyfill'
import type { InlineGeneration } from '@shared/inline/contracts'
import { fillNewPassword } from '@shared/autofill/fill'
import { captureSubmission } from '@shared/autofill/fields'
import { OFFER_CARD_PATH } from '@shared/inline/offer-card'
import {
  offerMayBeHeld,
  SAVE_OFFER_UNTIL_KEY,
  shouldOfferSave,
  type SaveOfferTicket
} from '@shared/inline/save-offer'
import {
  DEFAULT_SUGGEST,
  parseSuggestPrefs,
  stepLength,
  SUGGEST_PREFS_KEY,
  toggleOption,
  type SuggestPrefs
} from '@shared/inline/suggest'
import { SUGGEST_COPY, suggestionFor } from '@shared/inline/view-model'
import { fillRefusalText } from '@shared/vault/copy'
import type { SuggestAction, SuggestContent } from './inline-suggest-view'
import type { InlineView } from './inline-view'
import { loadPsl } from './psl-lazy'

type Ask = <T>(payload: unknown) => Promise<T | null>

interface Suggester {
  /** The menu content for a new-password field: a fresh suggestion the first time. */
  content(): SuggestContent
  act(action: SuggestAction, e: MouseEvent, field: HTMLInputElement): void
  /** Offer to save when a login form is submitted, typed or generated. */
  onSubmit(form: HTMLFormElement): void
  /** Show an offer held for this page (after a submit that navigated here). */
  showPending(): Promise<void>
}

export function createSuggester(deps: {
  readonly ask: Ask
  readonly view: () => InlineView | null
  /** Draw the menu again with the current content. */
  readonly rerender: () => void
  readonly close: () => void
}): Suggester {
  let prefs: SuggestPrefs = DEFAULT_SUGGEST
  let password = ''
  let customizing = false
  let copied = false
  let note: string | undefined

  const prefsReady = browser.storage.local
    .get(SUGGEST_PREFS_KEY)
    .then((stored) => {
      prefs = parseSuggestPrefs(stored[SUGGEST_PREFS_KEY])
    })
    .catch(() => undefined)

  let generating = false
  let generation = 0
  const fresh = () => {
    const id = ++generation
    generating = true
    password = ''
    copied = false
    note = SUGGEST_COPY.generating
    // The fill gate's site list comes in while the password is made, ready for "Use".
    void prefsReady
      .then(() => Promise.all([deps.ask<InlineGeneration>({ type: 'inline.generate' }), loadPsl()]))
      .then(([generated]) => generated)
      .catch(() => null)
      .then((r) => {
        if (id !== generation) {
          return
        }
        generating = false
        const suggestion = suggestionFor(r)
        password = suggestion.password
        note = suggestion.note
        deps.rerender()
      })
  }
  const change = (next: SuggestPrefs) => {
    prefs = next
    ++generation
    generating = true
    password = ''
    copied = false
    note = SUGGEST_COPY.generating
    void browser.storage.local
      .set({ [SUGGEST_PREFS_KEY]: prefs })
      .then(fresh)
      .catch(() => {
        generating = false
        password = ''
        note = SUGGEST_COPY.unavailable
        deps.rerender()
      })
  }

  const fill = (e: MouseEvent, field: HTMLInputElement) => {
    // Close the menu first: drawn over the confirm box, it would make that box count as covered.
    if (!password || generating) {
      return
    }
    deps.close()
    const r = fillNewPassword(document, password, {
      trigger: 'user-action',
      isTrusted: e.isTrusted,
      within: field
    })
    if (r.ok) {
      return
    }
    note = fillRefusalText(r.reason)
  }

  const copy = () => {
    navigator.clipboard
      .writeText(password)
      .then(() => {
        copied = true
        note = undefined
      })
      .catch(() => {
        note = SUGGEST_COPY.copyFailed
      })
      .finally(deps.rerender)
  }

  const viewSaved = (e: MouseEvent) => {
    void deps
      .ask<{ ok: boolean; reason?: string }>({
        type: 'inline.openVault',
        isTrusted: e.isTrusted
      })
      .then((r) => {
        if (r?.ok) {
          deps.close()
        } else {
          note = r?.reason ?? SUGGEST_COPY.openPanel
          deps.rerender()
        }
      })
  }

  const ACTIONS: Record<SuggestAction, (e: MouseEvent, field: HTMLInputElement) => void> = {
    fill,
    copy,
    viewSaved,
    regenerate: fresh,
    customize: () => {
      customizing = !customizing
    },
    shorter: () => change(stepLength(prefs, -1)),
    longer: () => change(stepLength(prefs, 1)),
    symbols: () => change(toggleOption(prefs, 'symbols')),
    digits: () => change(toggleOption(prefs, 'digits')),
    upper: () => change(toggleOption(prefs, 'upper'))
  }

  // The page's frame learns only that there is an offer: the card is our own page in a frame,
  // which trades the ticket for the login with the worker and saves it from there.
  const showPending = async () => {
    // Every frame of every page runs this: ask the worker (and wake it) only when it held one.
    const stored = await browser.storage.local.get(SAVE_OFFER_UNTIL_KEY).catch(() => ({}))
    if (!offerMayBeHeld((stored as Record<string, unknown>)[SAVE_OFFER_UNTIL_KEY], Date.now())) {
      return
    }
    const offer = await deps.ask<SaveOfferTicket>({ type: 'inline.pendingSave' })
    if (offer) {
      deps.view()?.showOffer(`${browser.runtime.getURL(OFFER_CARD_PATH)}#${offer.ticket}`)
    }
  }

  return {
    content() {
      if (!password && !generating && !note) {
        fresh()
      }
      return { password, prefs, customizing, copied, ...(note ? { note } : {}) }
    },
    act(action, e, field) {
      if (!e.isTrusted) {
        return
      }
      ACTIONS[action](e, field)
      if (action !== 'fill' || note) {
        deps.rerender()
      }
    },
    onSubmit(form) {
      const submitted = captureSubmission(form)
      if (!submitted || !shouldOfferSave(submitted)) {
        return
      }
      password = ''
      void deps
        .ask({
          type: 'inline.offerSave',
          username: submitted.username,
          password: submitted.password
        })
        .then(showPending)
    },
    showPending
  }
}
