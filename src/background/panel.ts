// Opening the side panel (Chrome) or sidebar (Firefox) from the worker. Both browsers allow it
// only in answer to a user gesture: a shortcut, a menu click, or a click in our in-field menu.
// A shell, excluded from coverage.

import browser from 'webextension-polyfill'

export async function openPanel(windowId?: number): Promise<void> {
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
