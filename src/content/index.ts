// Content script — injected programmatically by the worker under `activeTab`, never
// declared in the manifest (see scripts/manifest.shared.mjs for why). Once the user grants
// all-sites access it is also registered for every page (background/inline-register.ts), so
// the in-field vault can show without a click first.
//
// A SHELL by design: it extracts text and replies. It has no network access and must never
// import src/shared/gateway/** — enforced by eslint (`contextBoundaries`) and by the import
// graph (.dependency-cruiser.cjs). Excluded from coverage; covered by e2e. The extraction
// rules themselves live in shared/extract/page-text.ts, unit tested against jsdom.

import browser from 'webextension-polyfill'
import { extractPage } from '@shared/extract/page-text'
import { envelope, parseRequest } from '@shared/messaging/contracts'
import { runPageTool } from '@shared/agent/aria'
import { fillItem, fillNewPassword, scanForms } from '@shared/autofill/fill'
import { captureCard, newLoginUsername } from '@shared/autofill/fields'
import { isPaymentFrame } from '@shared/autofill/safety'
import {
  beforeInlineFill,
  inlineFillRefused,
  inlineTarget,
  openInlineMenu,
  showFramedCards,
  startInlineVault
} from './inline'
import { installPressGuard } from './inline-view'
import { inlineAllowed, type FrameEnv } from '@shared/inline/anchors'
import { aimAt, pointerPresses, pointerTarget } from '@shared/agent/pointer'
import type { ContentPointerRequest } from '@shared/messaging/contracts'
import { hidePointer, pointTo, showPointer } from './agent-pointer'
import { makesHtmlElements } from '@shared/dom/html-document'
import { watchForScribe } from './scribe-loader'
import { startPageLanguage } from './page-language'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'
import { isScribeFocused } from '@shared/writing/panel-contracts'
import { focusedField } from '@shared/writing/focused'
import { loadPsl } from './psl-lazy'

type ContentRequest = NonNullable<ReturnType<typeof parseRequest>>
type Handler = (req: ContentRequest) => unknown
type Of<T extends ContentRequest['type']> = Extract<ContentRequest, { type: T }>

/**
 * The agent's pointer goes to the element first, as the desktop's web_use pointer does, so
 * whoever watches the tab sees what is being done. Best effort: it never blocks the action.
 */
async function pointFirst(req: ContentPointerRequest): Promise<void> {
  const el = pointerTarget(document, req)
  if (!el) {
    // A step on no element (a scroll, a key, a read) still shows the agent is here.
    showPointer()
    return
  }
  el.scrollIntoView?.({ block: 'center' })
  const view = { width: window.innerWidth, height: window.innerHeight }
  await pointTo(aimAt(el.getBoundingClientRect(), view), pointerPresses(req)).catch(() => undefined)
}

// What the content script answers, one line each. Fills are only ever asked for by the
// worker after a click in extension UI; the trigger is a user action and the click's
// isTrusted rides along to the safety gate.
const HANDLERS = {
  'page.call': async (req: Of<'page.call'>) => {
    await pointFirst(req)
    return runPageTool(document, req)
  },
  'agent.end': () => {
    hidePointer()
    return { ok: true }
  },
  'agent.show': () => {
    showPointer()
    return { ok: true }
  },
  'autofill.choose': () => ({ ok: openInlineMenu() }),
  'autofill.fill': async (req: Of<'autofill.fill'>) => {
    await loadPsl()
    const within = req.inField ? inlineTarget() : null
    if (req.inField) {
      beforeInlineFill()
    }
    const outcome = fillItem(document, req.item, {
      trigger: 'user-action',
      isTrusted: req.isTrusted,
      revealedFor: req.origin,
      ...(req.totp ? { totp: req.totp } : {}),
      ...(within ? { within } : {})
    })
    if (req.inField && !outcome.ok) {
      inlineFillRefused(outcome.reason)
    }
    return outcome
  },
  'autofill.newPassword': async (req: Of<'autofill.newPassword'>) => {
    await loadPsl()
    const outcome = fillNewPassword(document, req.password, {
      trigger: 'user-action',
      isTrusted: req.isTrusted,
      revealedFor: req.origin
    })
    // Who the new login is for, so the worker can save it; only after a fill the gate allowed.
    return outcome.ok ? { ...outcome, username: newLoginUsername(document) } : outcome
  },
  'autofill.scan': () => scanForms(document),
  // Only a card processor's own frame answers: what the page itself holds, its script reads.
  'autofill.readCard': () =>
    isPaymentFrame(location.href) ? captureCard(document, true) : undefined,
  'inline.showCards': (req: Of<'inline.showCards'>) => {
    showFramedCards(req.matches)
    return { ok: true }
  },
  'inline.hideCards': () => {
    showFramedCards(null)
    return { ok: true }
  },
  pageText: () => {
    const page = extractPage(document)
    return {
      ok: true,
      title: page.title,
      url: page.url,
      text: page.text,
      truncated: page.truncated
    }
  }
}

// The worker re-injects on every request rather than tracking which tabs are primed, so
// this guard is what keeps a second injection from stacking a second listener and replying
// twice to the same message.
function opacityOf(el: Element | null): number {
  const v = el ? Number.parseFloat(getComputedStyle(el).opacity) : 1
  return Number.isNaN(v) ? 1 : v
}

function frameEnv(): FrameEnv {
  let sandboxed = false
  try {
    sandboxed = window.frameElement?.hasAttribute('sandbox') ?? false
  } catch {
    // A cross-origin parent hides frameElement; window.origin still catches opaque sandboxes.
  }
  return {
    protocol: location.protocol,
    origin: window.origin,
    sandboxed,
    htmlOpacity: opacityOf(document.documentElement),
    bodyOpacity: opacityOf(document.body),
    html: makesHtmlElements(document)
  }
}

const FLAG = '__offgridContentReady'
const self_ = globalThis as unknown as Record<string, boolean>

if (!self_[FLAG]) {
  self_[FLAG] = true

  // Before any page script: our presses on the key icon list are caught first (inline-view).
  installPressGuard()

  // The key icon in sign-in fields: web pages only, never a sandboxed or faded-out frame.
  // Judged once the document exists; this script starts before it does.
  // Vault or Scribe switched off in Settings starts nothing here: no key icon, no save offer, no
  // writing help. The worker refuses them too, for a page that loaded while they were on.
  const startWhenReady = () => {
    if (!inlineAllowed(frameEnv())) {
      return
    }
    void browser.storage.local
      .get(PREFS_KEY)
      .catch(() => ({}))
      .then((stored) => {
        const { features } = parsePrefs((stored as Record<string, unknown>)[PREFS_KEY])
        if (!features.vault && !features.scribe) {
          return
        }
        // The key icon and its menu are drawn in the extension's language, so it loads first.
        void startPageLanguage().then(() => {
          if (features.vault) {
            startInlineVault()
          }
          // Writing help in every text box, under the same frame rules as the vault's icon. Its
          // bundle loads only once a text box is focused here (./scribe-loader.ts).
          if (features.scribe) {
            watchForScribe()
          }
        })
      })
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startWhenReady, { once: true })
  } else {
    startWhenReady()
  }

  // Not async: a message this script does not answer (Scribe's, in its own bundle) must get no
  // reply from here, not a promise of undefined that would win the race.
  browser.runtime.onMessage.addListener((raw: unknown) => {
    // The panel's Writing screen asks for the box the person is in.
    if (isScribeFocused(raw)) {
      return Promise.resolve(envelope(focusedField(document)))
    }
    const req = parseRequest(raw)
    const handle = req ? (HANDLERS[req.type as keyof typeof HANDLERS] as Handler | undefined) : null
    return handle && req
      ? Promise.resolve(handle(req as never)).then((result) => envelope(result))
      : undefined
  })
}
