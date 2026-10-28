// The save offer card, framed inside the page by the content script (shared/inline/offer-card.ts).
// It is an extension page, so the page can neither read the login it shows nor hear what the
// user types into it. A shell, excluded from coverage: the card is offerBody (tested in
// content/inline-suggest-view.test.ts), the requests are shared/inline/offer-card.ts.

import browser from 'webextension-polyfill'
import { offerBody, SUGGEST_CSS } from '@/content/inline-suggest-view'
import { make, onPress } from '@/content/inline-view'
import { envelope, type FillResult } from '@shared/messaging/contracts'
import type { CardFrameMessage, OfferCardRequest } from '@shared/inline/offer-card'
import type { OfferCard } from '@shared/inline/save-offer'
import { SAVE_COPY, saveOfferText } from '@shared/inline/view-model'

const ticket = location.hash.slice(1)

const ask = async <T>(payload: OfferCardRequest): Promise<T | null> => {
  const reply = (await browser.runtime.sendMessage(envelope(payload))) as
    { payload?: T } | undefined
  return reply?.payload ?? null
}

// Only the height and "done" ever leave this frame; the page can see these messages.
const tell = (m: CardFrameMessage) => window.parent.postMessage(m, '*')

const sheet = new CSSStyleSheet()
sheet.replaceSync(`${SUGGEST_CSS}
html, body { margin: 0; background: transparent; }
body { font: 13px/1.35 Menlo, ui-monospace, SFMono-Regular, monospace; }
`)
document.adoptedStyleSheets = [sheet]

const card = make('div', 'offer')
card.setAttribute('role', 'dialog')
card.setAttribute('aria-label', 'Off Grid AI vault')
document.body.append(card)
new ResizeObserver(() => tell({ offgridOffer: 'size', height: card.offsetHeight })).observe(card)

const done = (text: string) => {
  card.replaceChildren(...offerBody({ make, onPress }, text, null))
  window.setTimeout(() => tell({ offgridOffer: 'close' }), 4000)
}

void ask<OfferCard>({ type: 'offerCard.get', ticket }).then((login) => {
  if (!login) {
    tell({ offgridOffer: 'close' })
    return
  }
  card.replaceChildren(
    ...offerBody({ make, onPress }, saveOfferText(login), {
      login,
      onSave: (e, edited) => {
        if (!e.isTrusted) {
          return
        }
        void ask<FillResult>({ type: 'offerCard.save', ticket, isTrusted: true, ...edited }).then(
          (r) => done(r?.ok ? SAVE_COPY.saved : r && !r.ok ? r.reason : 'Not saved.')
        )
      },
      onDismiss: () => {
        void ask({ type: 'offerCard.discard', ticket })
        tell({ offgridOffer: 'close' })
      }
    })
  )
})
