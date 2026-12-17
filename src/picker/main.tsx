// The saved-logins picker, framed in the sign-in field's list by the content script
// (shared/inline/picker.ts). It is an extension page, so the page can neither read the
// usernames listed nor hear what is typed into the search box. A shell, excluded from
// coverage: the rules are shared/inline/picker.ts, the e2e drives it in a real browser.

import { createRoot } from 'react-dom/client'
import { INLINE_CSS } from '@/content/inline-view'
import { ask, reportHeight, tell } from '@/frames/channel'
import type { FillResult } from '@shared/messaging/contracts'
import type { PickerAccounts } from '@shared/inline/picker'
import { noticeFor } from '@shared/inline/view-model'
import { Picker } from './Picker'
import { PICKER_LOADING_CSS, PickerLoading } from './PickerLoading'
import { applyLanguage } from '@/ui/applyLanguage'

const NO_ANSWER = 'Could not fill here. Use Fill in the Off Grid AI panel.'

const sheet = new CSSStyleSheet()
sheet.replaceSync(`${INLINE_CSS}
html, body { margin: 0; background: transparent; }
body { font: var(--og-type-h3-size)/1.35 Menlo, ui-monospace, SFMono-Regular, monospace; color: var(--og-text); }
.search { display: flex; align-items: center; gap: var(--og-space-sm); padding: var(--og-space-sm);
  border-bottom: 1px solid var(--og-border); }
.search > svg { flex: none; width: var(--og-type-h2-size); height: var(--og-type-h2-size); color: var(--og-text-secondary); }
.searchinput { flex: 1; min-width: 0; box-sizing: border-box; border: 1px solid rgb(var(--og-rgb-text) / .18);
  border-radius: 6px; padding: var(--og-space-xs) var(--og-space-sm); font: inherit; color: inherit; background: transparent; }
.searchinput:focus-visible { outline: 2px solid var(--og-primary); outline-offset: -1px; }
.searchinput::-webkit-search-cancel-button { display: none; }
.search > button { display: grid; place-items: center; flex: none; border: 0; border-radius: 999px;
  padding: var(--og-space-xs); background: none; color: var(--og-text-secondary); cursor: pointer; }
.search > button:hover { color: var(--og-text); }
.search > button:focus-visible { outline: 2px solid var(--og-primary); outline-offset: -1px; }
.search > button svg { width: var(--og-type-body-size); height: var(--og-type-body-size); }
.rows { list-style: none; margin: 0; padding: 0; }
.row[aria-selected="true"] { background: rgb(var(--og-rgb-primary) / .1); }
.empty { padding: var(--og-space-md); color: var(--og-text-secondary); }
.notice { border-top: 1px solid var(--og-border); }
`)
const loadingSheet = new CSSStyleSheet()
loadingSheet.replaceSync(PICKER_LOADING_CSS)
document.adoptedStyleSheets = [sheet, loadingSheet]

const mount = document.getElementById('root') as HTMLElement
reportHeight(mount)
const close = () => tell({ offgridFrame: 'close', refocus: true })
const root = createRoot(mount)
// The worker answers from the desktop's vault, which can take a moment: say so meanwhile.
void applyLanguage()
  .then(() => {
    root.render(<PickerLoading />)
    return ask<PickerAccounts>({ type: 'picker.accounts' })
  })
  .then((found) => {
    if (!found) {
      close()
      return
    }
    if (found.state !== 'ready' || !found.accounts.length) {
      const notice =
        found.state === 'ready' ? noticeFor({ ...found, count: 0 }, found.kind) : noticeFor(found)
      root.render(<div className="notice">{notice?.text ?? NO_ANSWER}</div>)
      return
    }
    root.render(
      <Picker
        kind={found.kind}
        accounts={found.accounts}
        onClose={close}
        onFill={async (account) => {
          const r = await ask<FillResult>({
            type: 'picker.fill',
            uuid: account.uuid,
            isTrusted: true
          })
          if (r?.ok) {
            close()
            return null
          }
          return r && !r.ok ? r.reason : NO_ANSWER
        }}
      />
    )
  })
