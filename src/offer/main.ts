// The save offer card, framed inside the page by the content script (shared/inline/offer-card.ts).
// It is an extension page, so the page can neither read the login it shows nor hear what the
// user types into it. A shell, excluded from coverage: the card is offerBody (tested in
// content/inline-suggest-view.test.ts), the requests are shared/inline/offer-card.ts.

import { cardOfferBody, offerBody, SUGGEST_CSS } from '@/content/inline-suggest-view'
import { make, onPress } from '@/content/inline-view'
import { ask, reportHeight, tell } from '@/frames/channel'
import { OPEN_APP_URL } from '@shared/desktop/open-app'
import type { OfferCard, OfferLogin, OfferPayment, SaveOutcome } from '@shared/inline/save-offer'
import { SAVE_COPY, saveCardText, saveOfferText } from '@shared/inline/view-model'
import { INLINE_TOKENS } from '@shared/inline/tokens'
import { t } from '@offgrid/i18n'
import { applyLanguage } from '@/ui/applyLanguage'

const close = () => tell({ offgridFrame: 'close', refocus: false })

const sheet = new CSSStyleSheet()
sheet.replaceSync(`${INLINE_TOKENS}${SUGGEST_CSS}
html, body { margin: 0; background: transparent; }
body { font: var(--og-type-h3-size)/1.35 Menlo, ui-monospace, SFMono-Regular, monospace; }
`)
document.adoptedStyleSheets = [sheet]

const card = make('div', 'offer')
card.setAttribute('role', 'dialog')
document.body.append(card)
reportHeight(card)

const done = (text: string) => {
  card.replaceChildren(...offerBody({ make, onPress }, text, null))
  window.setTimeout(close, 4000)
}

const openDesktop = () => {
  const link = document.createElement('a')
  link.href = OPEN_APP_URL
  document.body.append(link)
  link.click()
  link.remove()
}

/**
 * The card with its fields. After a refused save it comes back with the reason and what the
 * person typed, so Save works again once the vault is unlocked or Desktop is open.
 */
const show = (login: OfferLogin, text: string) => {
  card.replaceChildren(
    ...offerBody({ make, onPress }, text, {
      login,
      onSave: (e, edited) => {
        if (!e.isTrusted) {
          return
        }
        void ask<SaveOutcome>({ type: 'offerCard.save', isTrusted: true, ...edited }).then((r) => {
          if (r?.ok) {
            done(SAVE_COPY.saved)
          } else if (r?.away) {
            show({ ...login, ...edited, away: true }, r.reason)
          } else {
            done(r?.reason ?? t('Not saved.'))
          }
        })
      },
      onDismiss: () => {
        void ask({ type: 'offerCard.discard' })
        close()
      },
      ...(login.away ? { onOpenDesktop: (e: MouseEvent) => e.isTrusted && openDesktop() } : {})
    })
  )
}

/** The same for a payment card. A mistyped number keeps the fields open with the reason. */
const showCard = (offer: OfferPayment, text: string, note?: string) => {
  card.replaceChildren(
    ...cardOfferBody({ make, onPress }, text, {
      card: offer.card,
      update: offer.update,
      note,
      onSave: (e, edited) => {
        if (!e.isTrusted) {
          return
        }
        void ask<SaveOutcome>({ type: 'offerCard.saveCard', isTrusted: true, card: edited }).then(
          (r) => {
            if (r?.ok) {
              done(SAVE_COPY.saved)
            } else if (r?.away) {
              showCard({ ...offer, card: edited, away: true }, r.reason)
            } else if (r?.retry) {
              showCard({ ...offer, card: edited }, text, r.reason)
            } else {
              done(r?.reason ?? t('Not saved.'))
            }
          }
        )
      },
      onDismiss: () => {
        void ask({ type: 'offerCard.discard' })
        close()
      },
      ...(offer.away ? { onOpenDesktop: (e: MouseEvent) => e.isTrusted && openDesktop() } : {})
    })
  )
}

const showOffer = (offer: OfferCard) =>
  'card' in offer ? showCard(offer, saveCardText(offer)) : show(offer, saveOfferText(offer))

// The card's words come in the extension's language, so it loads first.
void applyLanguage()
  .then(() => {
    card.setAttribute('aria-label', t('Off Grid AI vault'))
    return ask<OfferCard>({ type: 'offerCard.get' })
  })
  .then((login) => {
    if (login) {
      showOffer(login)
    } else {
      close()
    }
  })
