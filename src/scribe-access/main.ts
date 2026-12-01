// "Check writing on every site", framed in Scribe's card the first time the person clicks the
// badge. The all-sites grant can only be asked from an extension page in a click, never from a
// content script, so the button lives here. Nothing is read or sent: the frame asks the browser
// and says it is done. A shell, behaviour-tested.

import browser from 'webextension-polyfill'
import { make, onPress } from '@/content/inline-view'
import { SUGGEST_CSS } from '@/content/inline-suggest-view'
import { reportHeight, tell } from '@/frames/channel'
import { ALL_SITES } from '@shared/bridge/task-access'
import { INLINE_TOKENS } from '@shared/inline/tokens'
import { SCRIBE_COPY } from '@shared/writing/copy'
import { applyLanguage } from '@/ui/applyLanguage'

const sheet = new CSSStyleSheet()
sheet.replaceSync(`${INLINE_TOKENS}${SUGGEST_CSS}
html, body { margin: 0; background: transparent; }
body { font: var(--og-type-h3-size)/1.35 Menlo, ui-monospace, SFMono-Regular, monospace; color: var(--og-text); }
.access { display: grid; gap: var(--og-space-sm); padding: var(--og-space-sm) var(--og-space-md); }
`)
document.adoptedStyleSheets = [sheet]

// The words come in the extension's language, so it loads first.
void applyLanguage().then(() => {
  const box = make('div', 'access')
  const why = make('div', 'note', SCRIBE_COPY.allSitesWhy)
  const allow = make('button', 'btn primary', SCRIBE_COPY.allSites)
  allow.type = 'button'
  onPress(allow, () => {
    void browser.permissions
      .request(ALL_SITES)
      .catch(() => false)
      .then(() => tell({ offgridFrame: 'close', refocus: true }))
  })
  box.append(allow, why)
  document.body.append(box)
  reportHeight(box)
})
