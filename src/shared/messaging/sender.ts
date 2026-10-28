// Who may ask the worker for anything: this extension's own pages (the panel), never a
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

/** A frame of a web page in one of the user's tabs, as the browser reports it. */
export function isPageFrame(
  sender: SenderLike & { readonly tab?: unknown },
  extensionId: string
): boolean {
  return (
    sender.id === extensionId &&
    sender.tab !== undefined &&
    typeof sender.url === 'string' &&
    /^https?:\/\//.test(sender.url)
  )
}

/**
 * Our save offer card (shared/inline/offer-card.ts): an extension page framed inside a web
 * page's tab. It gets its own small contract, never the panel's, so it is told apart first.
 * Its URL may carry the ticket after `#`.
 */
export function isOfferCard(
  sender: SenderLike & { readonly tab?: unknown },
  extensionId: string,
  cardUrl: string
): boolean {
  return (
    sender.id === extensionId &&
    sender.tab !== undefined &&
    typeof sender.url === 'string' &&
    (sender.url === cardUrl || sender.url.startsWith(`${cardUrl}#`))
  )
}
