// How this build lets Off Grid AI Desktop drive a web task tab, and which permission that
// takes. One source for the panel switch and the worker. Pure.
//
//   cdp   Chromium. The optional `debugger` permission; the desktop's Playwright drives the tab
//         over the debugger protocol. Chrome shows its debugging bar while a task runs.
//   page  Firefox, which has no debugger API for extensions. All-sites access, so the
//         extension can answer the desktop's Playwright tools from inside the task tab.

export const ALL_SITES = { origins: ['<all_urls>'] }
export const DEBUGGER = { permissions: ['debugger'] }

export type TaskMode = 'cdp' | 'page'

/** The debugger path where the manifest offers it, the in-page path otherwise. */
export function taskMode(manifestPermissions: readonly string[]): TaskMode {
  return manifestPermissions.includes('debugger') ? 'cdp' : 'page'
}

export function taskPermission(mode: TaskMode): {
  readonly permissions?: string[]
  readonly origins?: string[]
} {
  return mode === 'cdp' ? DEBUGGER : ALL_SITES
}
