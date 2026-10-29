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

const NO_ANSWER = 'Could not fill here. Use Fill in the Off Grid AI panel.'

const sheet = new CSSStyleSheet()
sheet.replaceSync(`${INLINE_CSS}
html, body { margin: 0; background: transparent; }
body { font: 13px/1.35 Menlo, ui-monospace, SFMono-Regular, monospace; color: #111; }
.search { display: flex; align-items: center; gap: 8px; padding: 8px 10px;
  border-bottom: 1px solid rgba(0,0,0,.08); }
.search > svg { flex: none; width: 16px; height: 16px; color: #666; }
.searchinput { flex: 1; min-width: 0; box-sizing: border-box; border: 1px solid rgba(0,0,0,.18);
  border-radius: 6px; padding: 6px 8px; font: inherit; color: inherit; background: transparent; }
.searchinput:focus-visible { outline: 2px solid #059669; outline-offset: -1px; }
.searchinput::-webkit-search-cancel-button { display: none; }
.close { display: grid; place-items: center; }
.close svg { width: 14px; height: 14px; }
.rows { list-style: none; margin: 0; padding: 0; }
.row[aria-selected="true"] { background: #ecfdf5; }
.empty { padding: 12px; color: #555; }
.notice { border-top: 1px solid rgba(0,0,0,.08); }
@media (prefers-color-scheme: dark) {
  body { color: #eee; }
  .search, .notice { border-color: rgba(255,255,255,.1); }
  .search > svg { color: #aaa; }
  .searchinput { border-color: rgba(255,255,255,.2); }
  .row[aria-selected="true"] { background: rgba(52,211,153,.12); }
  .empty { color: #aaa; }
}
`)
const loadingSheet = new CSSStyleSheet()
loadingSheet.replaceSync(PICKER_LOADING_CSS)
document.adoptedStyleSheets = [sheet, loadingSheet]

const mount = document.getElementById('root') as HTMLElement
reportHeight(mount)
const close = () => tell({ offgridFrame: 'close', refocus: true })
const root = createRoot(mount)
// The worker answers from the desktop's vault, which can take a moment: say so meanwhile.
root.render(<PickerLoading />)

void ask<PickerAccounts>({ type: 'picker.accounts' }).then((found) => {
  if (!found) {
    close()
    return
  }
  if (found.state !== 'ready' || !found.accounts.length) {
    const notice = noticeFor(found.state === 'ready' ? { ...found, count: 0 } : found)
    root.render(<div className="notice">{notice?.text ?? NO_ANSWER}</div>)
    return
  }
  root.render(
    <Picker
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
