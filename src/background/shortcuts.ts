// Keyboard shortcuts and the right-click menu. A shell (excluded from coverage): what each
// entry does is shared/shortcuts.ts, and fills go through the same path and safety gate as
// a click in the panel.
//
// A shortcut press or a menu click is a user gesture: it grants activeTab for the tab and
// lets the worker open the panel. Fills started here pass isTrusted: true for that reason.

import browser from 'webextension-polyfill'
import {
  PENDING_PROMPT_KEY,
  isMenuId,
  menuAllowed,
  menuFor,
  promptFor,
  shortcutFill,
  type MenuId
} from '@shared/shortcuts'
import type { FeatureSwitches } from '@shared/prefs/prefs'
import { PANEL_ROUTE_KEY, vaultRouteFor } from '@shared/inline/panel-route'
import { rewriteRouteFor } from '@shared/writing/review-route'
import { envelope } from '@shared/messaging/contracts'
import { newRequestId } from '@shared/vault/correlator'
import { DEFAULT_RANDOM } from '@shared/vault/generator-options'
import { desktop } from './desktop'
import { featureSwitches, onFeatureSwitches } from './features'
import { openPanel } from './panel'
import { readField } from './scribe'
import { fillFromVault, fillPassword, prepare, siteInfo } from './vault'

/**
 * Fill login (shortcut or menu). Every outcome answers on screen: one login fills; anything else
 * (several logins, none, a locked vault, no pairing, the desktop away, a refused fill, a page
 * that cannot be filled) opens the in-field menu with its line and step, or the panel's vault
 * where the page has no menu to open.
 */
async function fillBestLogin(tab: browser.Tabs.Tab | undefined): Promise<void> {
  const tabId = tab?.id
  if (tabId === undefined) {
    return
  }
  const site = await siteInfo(tabId)
  if (!site.origin) {
    // The panel's vault says why this page cannot be filled, with the grant when access is it.
    await showVault(tab?.windowId)
    return
  }
  const found = await desktop
    .vault({ id: newRequestId(), type: 'match', origin: site.origin })
    .catch(() => null)
  const action = shortcutFill(found?.type === 'matches' ? found.entries : [])
  const filled = action.kind === 'fill' ? await fillFromVault(action.uuid, true, tabId) : null
  if (!filled?.ok) {
    await chooseLogin(tabId, site.origin, tab?.windowId)
  }
}

/** The panel's vault, for the page the person is on (no site to search for). */
async function showVault(windowId?: number): Promise<void> {
  await browser.storage.session.set({ [PANEL_ROUTE_KEY]: vaultRouteFor('', Date.now()) })
  await openPanel(windowId).catch(() => undefined)
}

/** The in-field menu lists the logins or says what is in the way, else the panel's vault for the site. */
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

/** Generate and fill (shortcut or menu). A vault that cannot generate, or a fill the page refuses, is said the same way. */
async function generateAndFill(tab: browser.Tabs.Tab | undefined): Promise<void> {
  const tabId = tab?.id
  if (tabId === undefined) {
    return
  }
  const site = await siteInfo(tabId)
  if (!site.origin) {
    await showVault(tab?.windowId)
    return
  }
  const result = await desktop
    .vault({
      id: newRequestId(),
      type: 'generatePassword',
      spec: { mode: 'random', ...DEFAULT_RANDOM }
    })
    .catch(() => null)
  const filled =
    result?.type === 'password'
      ? await fillPassword(result.password, true, { tabId, origin: site.origin })
      : null
  if (!filled?.ok) {
    await chooseLogin(tabId, site.origin, tab?.windowId)
  }
}

/**
 * The selection as its box holds it (formatted, with its span, so the panel can Replace it in
 * place), read from the frame the menu was opened in; the menu's plain text where no box has it.
 */
async function rewriteSelection(
  tabId: number | undefined,
  info: browser.Menus.OnClickData
): Promise<void> {
  const frameId = info.frameId ?? 0
  const read = tabId === undefined ? null : await readField(tabId, frameId)
  const route =
    tabId === undefined
      ? null
      : rewriteRouteFor(read, { text: info.selectionText, at: { tabId, frameId }, now: Date.now() })
  if (route) {
    await browser.storage.session.set({ [PANEL_ROUTE_KEY]: route })
  }
}

/** The right-click menu, without the entries of a feature switched off in Settings. */
async function buildMenu(features: FeatureSwitches): Promise<void> {
  await browser.contextMenus.removeAll()
  for (const entry of menuFor(features)) {
    browser.contextMenus.create({
      id: entry.id,
      title: entry.title,
      contexts: [...entry.contexts]
    })
  }
}

/** A shortcut or menu entry of a switched-off feature does nothing. */
async function allowed(id: MenuId): Promise<boolean> {
  return menuAllowed(id, await featureSwitches())
}

export function registerShortcuts(): void {
  browser.commands.onCommand.addListener((command, tab) => {
    if (command === 'open-panel') {
      void openPanel(tab?.windowId)
    } else if (command === 'fill-login' || command === 'generate-password') {
      void allowed(command).then((ok) => {
        if (ok) {
          void (command === 'fill-login' ? fillBestLogin(tab) : generateAndFill(tab))
        }
      })
    }
  })

  browser.runtime.onInstalled.addListener(() => {
    void featureSwitches().then(buildMenu)
  })
  onFeatureSwitches((features) => void buildMenu(features).catch(() => undefined))

  // Not async: the panel must open inside the click's gesture. A switched-off feature's entries
  // are not in the menu (buildMenu).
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
      void generateAndFill(tab)
      return
    }
    if (id === 'rewrite-selection') {
      // Open first, inside the gesture; the panel's Writing screen takes the note as it lands.
      void openPanel(tab?.windowId)
      void rewriteSelection(tab?.id, info)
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
