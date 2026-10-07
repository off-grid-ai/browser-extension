// The permission web tasks from Off Grid AI Desktop need: all-sites access, so the extension
// can answer the desktop's Playwright tools inside the task tab (page.call). The same optional
// grant the panel asks for to read pages and show the vault in sign-in fields; one constant
// for all of them.
//
// Chrome also lets the desktop drive the task tab through chrome.debugger, a required Chrome
// permission (scripts/manifest.shared.mjs); it reaches only the tabs a task owns.

export const ALL_SITES = { origins: ['<all_urls>'] }
