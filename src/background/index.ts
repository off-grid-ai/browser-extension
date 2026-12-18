// Background service worker — the ONLY component that touches the network.
//
// Deliberately a SHELL: it wires browser.* events to logic that lives in src/shared/**.
// Excluded from coverage in vitest.config.ts and covered by the Playwright e2e instead.
// If a decision appears here, it belongs in shared/ with a unit test. The one thing this
// file is allowed to own is browser-API sequencing, because that is all it does.

import { leaveRun } from '@shared/chat/view-action'
import { desktop } from './desktop'
import browser from 'webextension-polyfill'
import { envelope, parseRequest } from '@shared/messaging/contracts'
import { isExtensionPage, isFramedPage, isPageFrame } from '@shared/messaging/sender'
import { OFFER_CARD_PATH, parseOfferCardRequest } from '@shared/inline/offer-card'
import { parsePickerRequest, PICKER_PATH } from '@shared/inline/picker'
import { parseInlineRequest } from '@shared/inline/contracts'
import { CHAT_PORT, parseCommand, portFrame, type ChatEvent } from '@shared/messaging/port'
import { handleRequest } from './requests'
import { keepAliveWhile } from '@shared/messaging/keep-alive'
import { controlRun, guideRun, runDesktopChat, resumeDesktopChat } from './agent'
import { registerShortcuts } from './shortcuts'
import { registerToolbarClick } from './action'
import { handleInline, handlePicker } from './inline'
import { handleOfferCard } from './inline-offers'
import { registerInlineVault } from './inline-register'
import { registerBrowserTasks } from './browser-tasks'
import { registerMeetingWatch } from './meeting-watch'
import { handleScribe, handleWritingPanel } from './scribe'
import { parseScribeRequest } from '@shared/writing/contracts'
import { parseWritingPanelRequest } from '@shared/writing/panel-contracts'
import { featureSwitches } from './features'
import { catalogFor } from './catalogs'
import { parseCatalogRequest } from '@shared/i18n/catalog-request'
import type { SwitchableFeature } from '@shared/prefs/prefs'

registerShortcuts()
registerToolbarClick()
registerInlineVault()
registerBrowserTasks()
registerMeetingWatch()

// One attached run per port. The panel is a single conversation surface, so a
// second start on the same port supersedes the first rather than interleaving into it.
const inFlight = new WeakMap<browser.Runtime.Port, AbortController>()

const fromOurPages = (sender: browser.Runtime.MessageSender | undefined) =>
  sender !== undefined && isExtensionPage(sender, browser.runtime.id, browser.runtime.getURL(''))

/**
 * Vault or Scribe switched off in Settings: a page gets nothing from it, even one that loaded
 * while it was on. No save offer, no logins, no fills, no writing help.
 */
async function ifOn(
  feature: SwitchableFeature,
  off: unknown,
  answer: () => Promise<unknown>
): Promise<unknown> {
  return (await featureSwitches())[feature] ? answer() : off
}

/** The in-field vault's and Scribe's requests from a page's frame. */
async function pageFrameRequest(
  raw: unknown,
  sender: browser.Runtime.MessageSender
): Promise<unknown> {
  const inline = parseInlineRequest(raw)
  if (inline) {
    const none =
      inline.type === 'inline.matches' || inline.type === 'inline.cards'
        ? { state: 'ready', site: '', count: 0 }
        : null
    return envelope(await ifOn('vault', none, () => handleInline(inline, sender)))
  }
  const scribe = parseScribeRequest(raw)
  if (!scribe) {
    return undefined
  }
  const none = scribe.type === 'scribe.state' ? { state: 'off' } : null
  return envelope(await ifOn('scribe', none, () => handleScribe(scribe, sender)))
}

browser.runtime.onMessage.addListener(
  async (raw: unknown, sender: browser.Runtime.MessageSender) => {
    // Our pages framed in a web page: each only its own contract, never the panel's.
    const framed = (path: string) =>
      isFramedPage(sender, browser.runtime.id, browser.runtime.getURL(path))
    if (framed(OFFER_CARD_PATH)) {
      const card = parseOfferCardRequest(raw)
      return card
        ? envelope(await ifOn('vault', null, () => handleOfferCard(card, sender)))
        : undefined
    }
    if (framed(PICKER_PATH)) {
      const picker = parsePickerRequest(raw)
      return picker
        ? envelope(await ifOn('vault', null, () => handlePicker(picker, sender)))
        : undefined
    }
    // A page's frame (our content script) may ask only for its language, the in-field vault and Scribe.
    if (isPageFrame(sender, browser.runtime.id)) {
      const catalog = parseCatalogRequest(raw)
      return catalog ? envelope(await catalogFor(catalog.code)) : pageFrameRequest(raw, sender)
    }
    const writing = fromOurPages(sender) ? parseWritingPanelRequest(raw) : null
    if (writing) {
      return envelope(await handleWritingPanel(writing))
    }
    const req = fromOurPages(sender) ? parseRequest(raw) : null
    if (!req) {
      return undefined
    }

    return envelope(await handleRequest(req))
  }
)

browser.runtime.onConnect.addListener((port) => {
  // Reject any port we did not define. An unrecognized name is either a bug or another
  // extension probing us.
  if (port.name !== CHAT_PORT || !fromOurPages(port.sender)) {
    port.disconnect()
    return
  }

  const send = (event: ChatEvent, runId: string): void => {
    try {
      port.postMessage(portFrame(event, runId))
    } catch {
      // The panel closed between our check and this post. Nothing to recover.
    }
  }

  port.onMessage.addListener((raw: unknown) => {
    const command = parseCommand(raw)
    if (!command) {
      return
    }

    if (command.type === 'cancel') {
      leaveRun(inFlight.get(port), 'stop')
      return
    }

    if (command.type === 'control') {
      void controlRun(inFlight.get(port), command.intent)
      return
    }

    if (command.type === 'guide') {
      void guideRun(inFlight.get(port), command.text, send)
      return
    }

    if (command.type === 'resume') {
      leaveRun(inFlight.get(port), 'switch-chat')
      const controller = new AbortController()
      inFlight.set(port, controller)
      void resumeDesktopChat(command.conversationId, controller, send)
      return
    }
    leaveRun(inFlight.get(port), 'switch-chat')
    const controller = new AbortController()
    inFlight.set(port, controller)
    void run({
      command: { ...command, runId: command.runId ?? crypto.randomUUID() },
      controller,
      send
    })
  })

  port.onDisconnect.addListener(() => {
    // Closing a view detaches it. Desktop continues and saves the result.
    leaveRun(inFlight.get(port), 'close-panel')
    inFlight.delete(port)
  })
})

interface RunContext {
  readonly command: Extract<ReturnType<typeof parseCommand>, { type: 'start' }>
  readonly controller: AbortController
  readonly send: (event: ChatEvent, runId: string) => void
}

/** Every run keeps the worker alive while it is in flight (shared/messaging/keep-alive.ts). */
function run(context: RunContext): Promise<void> {
  return keepAliveWhile(
    {
      tick: () => void browser.runtime.getPlatformInfo().catch(() => undefined),
      every: (ms, fn) => {
        const id = setInterval(fn, ms)
        return () => clearInterval(id)
      }
    },
    () => runMode(context)
  )
}

async function runMode(context: RunContext): Promise<void> {
  const access = await desktop.state().catch(() => null)
  if (!access?.paired || !access.features?.pro) {
    if (!context.controller.signal.aborted) {
      context.send(
        {
          type: 'error',
          kind: 'desktop',
          message: access?.paired
            ? 'The browser extension needs Off Grid AI Pro on the desktop.'
            : 'Connect this browser to Off Grid AI Desktop with Pro active.'
        },
        context.command.runId!
      )
    }
    return
  }
  return runDesktopChat(context.command, context.controller, context.send)
}
