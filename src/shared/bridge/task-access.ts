// The permission web tasks from Off Grid AI Desktop need: all-sites access, so the extension
// can answer the desktop's Playwright tools inside the task tab (page.call). The same optional
// grant the panel asks for to read pages and show the vault in sign-in fields; one constant
// for all of them.
//
// Not `debugger`: Chrome refuses it as an optional permission and drops it, and as a required
// one it would warn every user at install.

export const ALL_SITES = { origins: ['<all_urls>'] }
