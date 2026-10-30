// Keyboard shortcuts and the right-click menu. A shell (excluded from coverage): what each
// entry does is shared/shortcuts.ts, and fills go through the same path and safety gate as
// a click in the panel.
//
// A shortcut press or a menu click is a user gesture: it grants activeTab for the tab and
// lets the worker open the panel. Fills started here pass isTrusted: true for that reason.

import browser from 'webextension-polyfill'
import { MENU, PENDING_PROMPT_KEY, isMenuId, promptFor, shortcutFill } from '@shared/shortcuts'
import { PANEL_ROUTE_KEY, vaultRouteFor } from '@shared/inline/panel-route'
import { writingRouteFor } from '@shared/writing/review-route'
import { envelope } from '@shared/messaging/contracts'
import { newRequestId } from '@shared/vault/correlator'
import { DEFAULT_RANDOM } from '@shared/vault/generator-options'
import { desktop } from './desktop'
import { openPanel } from './panel'
import { fillFromVault, fillPassword, prepare, siteInfo } from './vault'

async function fillBestLogin(tab: browser.Tabs.Tab | undefined): Promise<void> {
  const tabId = tab?.id
  if (tabId === undefined) {
    return
  }
  const site = await siteInfo(tabId)
  if (!site.origin) {
    return
  }
  const found = await desktop.vault({ id: newRequestId(), type: 'match', origin: site.origin })
  const action = shortcutFill(found.type === 'matches' ? found.entries : [])
  if (action.kind === 'fill') {
    await fillFromVault(action.uuid, true, tabId)
  } else if (action.kind === 'choose') {
    await chooseLogin(tabId, site.origin, tab?.windowId)
  }
}

/** More than one login: the in-field menu lists them, else the panel's vault for the site. */
async function chooseLogin(tabId: number, origin: string, windowId?: number): Promise<void> {
  await prepare(tabId).catch(() => undefined)
  const opened = (await browser.tabs
    .sendMessage(tabId, envelope({ type: 'autofill.choose' }), { frameId: 0 })
    .catch(() => undefined)) as { payload?: { ok?: boolean } } | undefined
  if (opened?.payload?.ok) {
    return
  }
  await browser.storage.session.set({ [PANEL_ROUTE_KEY]: vaultRouteFor(origin, Date.now()) })
  await openPanel(windowId).catch(() => undefined)
}

async function generateAndFill(tabId: number | undefined): Promise<void> {
  if (tabId === undefined) {
    return
  }
  const site = await siteInfo(tabId)
  if (!site.origin) {
    return
  }
  const result = await desktop.vault({
    id: newRequestId(),
    type: 'generatePassword',
    spec: { mode: 'random', ...DEFAULT_RANDOM }
  })
  if (result.type === 'password') {
    await fillPassword(result.password, true, { tabId, origin: site.origin })
  }
}

export function registerShortcuts(): void {
  browser.commands.onCommand.addListener((command, tab) => {
    if (command === 'open-panel') {
      void openPanel(tab?.windowId)
    } else if (command === 'fill-login') {
      void fillBestLogin(tab)
    } else if (command === 'generate-password') {
      void generateAndFill(tab?.id)
    }
  })

  browser.runtime.onInstalled.addListener(() => {
    void browser.contextMenus.removeAll().then(() => {
      for (const entry of MENU) {
        browser.contextMenus.create({
          id: entry.id,
          title: entry.title,
          contexts: [...entry.contexts]
        })
      }
    })
  })

  browser.contextMenus.onClicked.addListener((info, tab) => {
    const id = info.menuItemId
    if (!isMenuId(id)) {
      return
    }
    if (id === 'fill-login') {
      void fillBestLogin(tab)
      return
    }
    if (id === 'generate-password') {
      void generateAndFill(tab?.id)
      return
    }
    if (id === 'rewrite-selection') {
      // Open first, inside the gesture; the panel's writing review takes the note as it lands.
      void openPanel(tab?.windowId)
      if (info.selectionText) {
        void browser.storage.session.set({
          [PANEL_ROUTE_KEY]: writingRouteFor(info.selectionText, Date.now())
        })
      }
      return
    }
    const prompt = promptFor(id, info.selectionText, Date.now())
    // Open first, inside the gesture; the panel picks the prompt up when it mounts.
    void openPanel(tab?.windowId)
    if (prompt) {
      void browser.storage.session.set({ [PENDING_PROMPT_KEY]: prompt })
    }
  })
}
