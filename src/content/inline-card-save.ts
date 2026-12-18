// A card typed on this page and paid with: held by the worker, to offer saving it. A shell (excluded
// from coverage): what counts as a card form is shared/autofill/fields.ts, what is offered is
// shared/inline/save-offer.ts, both tested. Nothing is saved without a click on Save in the offer.

import { captureCard, isPayButton } from '@shared/autofill/fields'
import { holdsPaymentFrame } from '@shared/autofill/safety'
import { isWholeNumber } from '@shared/vault/card'

/** The click and the submit it causes are one payment. */
const SAME_PAYMENT_MS = 3_000

export function watchCardSubmits(deps: {
  ask(payload: unknown): Promise<unknown>
  showPending(): Promise<void>
}): void {
  let last = { key: '', at: 0 }

  const paid = () => {
    const card = captureCard(document.body ?? document)
    // A processor's boxes are in frames of their own: the worker reads those.
    if (!isWholeNumber(card.number) && !holdsPaymentFrame(document)) {
      return
    }
    const key = `${card.number}:${card.expiry}`
    if (key === last.key && Date.now() - last.at < SAME_PAYMENT_MS) {
      return
    }
    last = { key, at: Date.now() }
    void deps.ask({ type: 'inline.offerCard', ...card }).then(() => deps.showPending())
  }

  document.addEventListener('submit', paid, true)
  // Many checkouts send the card from script, with no form submitted.
  document.addEventListener(
    'click',
    (e) => {
      const el = e.target instanceof Element ? e.target : null
      const button = el?.closest('button, [role="button"], input[type="submit"]')
      if (e.isTrusted && button && isPayButton(button)) {
        paid()
      }
    },
    true
  )
}
