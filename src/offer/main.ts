// The save offer card, framed inside the page by the content script (shared/inline/offer-card.ts).
// It is an extension page, so the page can neither read the login it shows nor hear what the
// user types into it. A shell, excluded from coverage: the card is offerBody (tested in
// content/inline-suggest-view.test.ts), the requests are shared/inline/offer-card.ts.

import { offerBody, SUGGEST_CSS } from '@/content/inline-suggest-view'
import { make, onPress } from '@/content/inline-view'
import { ask, reportHeight, tell } from '@/frames/channel'
import { OPEN_APP_URL } from '@shared/desktop/open-app'
import type { OfferCard, SaveOutcome } from '@shared/inline/save-offer'
import { SAVE_COPY, saveOfferText } from '@shared/inline/view-model'
import { INLINE_TOKENS } from '@shared/inline/tokens'

const close = () => tell({ offgridFrame: 'close', refocus: false })

const sheet = new CSSStyleSheet()
sheet.replaceSync(`${INLINE_TOKENS}${SUGGEST_CSS}
html, body { margin: 0; background: transparent; }
body { font: var(--og-type-h3-size)/1.35 Menlo, ui-monospace, SFMono-Regular, monospace; }
`)
document.adoptedStyleSheets = [sheet]

const card = make('div', 'offer')
card.setAttribute('role', 'dialog')
card.setAttribute('aria-label', 'Off Grid AI vault')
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
const show = (login: OfferCard, text: string) => {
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
            done(r?.reason ?? 'Not saved.')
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

void ask<OfferCard>({ type: 'offerCard.get' }).then((login) => {
  if (login) {
    show(login, saveOfferText(login))
  } else {
    close()
  }
})
