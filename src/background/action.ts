// The toolbar icon opens the chat panel directly; there is no popup in between.
//
// Chrome opens the side panel itself (setPanelBehavior), so the click stays a user gesture
// and still grants activeTab for the tab. Firefox has no such setting: the click handler
// toggles the sidebar synchronously, inside the gesture, which is the only way it is allowed.
// A shell, excluded from coverage.

import browser from 'webextension-polyfill'

interface ChromeSidePanel {
  setPanelBehavior(o: { openPanelOnActionClick: boolean }): Promise<void>
}

export function registerToolbarClick(): void {
  const sidePanel = (globalThis as { chrome?: { sidePanel?: ChromeSidePanel } }).chrome?.sidePanel
  if (sidePanel) {
    void sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined)
    return
  }
  const sidebar = (browser as unknown as { sidebarAction?: { toggle(): Promise<void> } })
    .sidebarAction
  browser.action.onClicked.addListener(() => {
    void sidebar?.toggle()
  })
}
