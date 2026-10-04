// Keyboard shortcuts and the right-click menu. A shell (excluded from coverage): what each
// entry does is shared/shortcuts.ts, and fills go through the same path and safety gate as
// a click in the panel.
//
// A shortcut press or a menu click is a user gesture: it grants activeTab for the tab and
// lets the worker open the panel. Fills started here pass isTrusted: true for that reason.

import browser from 'webextension-polyfill'
import { MENU, PENDING_PROMPT_KEY, isMenuId, promptFor } from '@shared/shortcuts'
import { generate } from '@shared/vault/generator'
import { newRequestId } from '@shared/vault/correlator'
import { DEFAULT_RANDOM } from '@shared/vault/generator'
import { desktop } from './desktop'
import { fillFromVault, fillPassword, siteInfo } from './vault'

async function openPanel(windowId?: number): Promise<void> {
  const chromeApi = (
    globalThis as { chrome?: { sidePanel?: { open(o: { windowId: number }): Promise<void> } } }
  ).chrome
  if (chromeApi?.sidePanel && windowId !== undefined) {
    await chromeApi.sidePanel.open({ windowId })
    return
  }
  const sidebar = (browser as unknown as { sidebarAction?: { open(): Promise<void> } })
    .sidebarAction
  await sidebar?.open()
}

async function fillBestLogin(): Promise<void> {
  const site = await siteInfo()
  if (!site.origin) {
    return
  }
  const found = await desktop.vault({ id: newRequestId(), type: 'match', origin: site.origin })
  const best = found.type === 'matches' ? found.entries[0] : undefined
  if (best) {
    await fillFromVault(best.uuid, true)
  }
}

async function generateAndFill(): Promise<void> {
  await fillPassword(generate({ mode: 'random', ...DEFAULT_RANDOM }), true)
}

export function registerShortcuts(): void {
  browser.commands.onCommand.addListener((command, tab) => {
    if (command === 'open-panel') {
      void openPanel(tab?.windowId)
    } else if (command === 'fill-login') {
      void fillBestLogin()
    } else if (command === 'generate-password') {
      void generateAndFill()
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
      void fillBestLogin()
      return
    }
    if (id === 'generate-password') {
      void generateAndFill()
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
