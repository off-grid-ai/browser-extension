// Close the panel. Chrome's side panel closes with window.close(); Firefox's sidebar needs
// sidebarAction.close(). A shell, excluded from coverage.

import browser from 'webextension-polyfill'

export function closePanel(): void {
  const sidebar = (browser as unknown as { sidebarAction?: { close(): Promise<void> } })
    .sidebarAction
  if (sidebar) {
    void sidebar.close()
    return
  }
  window.close()
}
