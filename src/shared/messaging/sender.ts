// Who may ask the worker for anything: this extension's own pages (panel, popup), never a
// content script. A content script runs inside a page the user does not control, so even
// though ours never sends requests, a page that found a way to make it do so must not reach
// the vault, the desktop link or the gateway through the worker (CLAUDE.md "Security").

export interface SenderLike {
  readonly id?: string
  /** For a content script this is the page's URL, so it never starts with ours. */
  readonly url?: string
}

export function isExtensionPage(sender: SenderLike, extensionId: string, baseUrl: string): boolean {
  return (
    sender.id === extensionId && typeof sender.url === 'string' && sender.url.startsWith(baseUrl)
  )
}
