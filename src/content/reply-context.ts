// The message a reply answers, read from the page, so a directed rewrite ("ask for budget and
// timeline") can use its names and details. Read only, never rewritten or returned. Only mail
// sites whose message bodies are known; elsewhere there is none.

/** Message bodies on each mail site, newest last in page order. */
const MESSAGE_BODIES: ReadonlyArray<{ readonly host: RegExp; readonly selector: string }> = [
  // Gmail: each opened message's body.
  { host: /(^|\.)mail\.google\.com$/, selector: 'div.a3s' },
  // Outlook on the web.
  { host: /(^|\.)outlook\.(live|office|office365)\.com$/, selector: '[aria-label="Message body"]' }
]

/** Enough of a thread to answer it; the newest messages win. */
const MAX_CONTEXT = 4000
const MAX_MESSAGES = 3

/** The thread above a reply field, oldest first, or undefined off a mail site or with none. */
export function replyContext(field: Element | null, doc: Document = document): string | undefined {
  const site = MESSAGE_BODIES.find((s) => s.host.test(doc.location.hostname))
  if (!site) {
    return undefined
  }
  const bodies = [...doc.querySelectorAll<HTMLElement>(site.selector)]
    // The draft itself is not the message it answers.
    .filter((el) => !field || (!el.contains(field) && !field.contains(el)))
    .map((el) => (el.innerText || el.textContent || '').trim())
    .filter(Boolean)
    .slice(-MAX_MESSAGES)
  if (!bodies.length) {
    return undefined
  }
  const text = bodies.join('\n\n---\n\n')
  return text.length > MAX_CONTEXT ? text.slice(text.length - MAX_CONTEXT) : text
}
