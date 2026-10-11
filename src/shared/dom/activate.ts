// Clicking an element from the content script the way the page expects. A link whose href is a
// javascript: URL would run that URL under the extension's own CSP, which blocks it and reports
// an error on the page (found on a real sign-up page). The page's click handlers, which do the
// real work behind href="javascript:void(0)", run either way, so the href is set aside for the
// click and put back at once.

/** The javascript: hrefs that do nothing themselves: the work is in the click handler. */
const NO_OP_SCRIPT = /^javascript:\s*(?:void\s*\(?\s*0\s*\)?)?\s*;?\s*$/i

export interface Activation {
  /** The link's own javascript: URL had real script the content script could not run. */
  readonly skippedScript: boolean
}

/** Said after a click whose link had script the agent could not run. */
export const SKIPPED_SCRIPT_NOTE =
  ' Its link runs page script the agent cannot start; if nothing changed, ask the user to click it.'

/** Scrolls it into view, as a person would, and clicks it. */
export function activate(el: HTMLElement): Activation {
  el.scrollIntoView?.({ block: 'center' })
  const href = el.tagName === 'A' ? el.getAttribute('href') : null
  if (!href || !/^\s*javascript:/i.test(href)) {
    el.click()
    return { skippedScript: false }
  }
  el.removeAttribute('href')
  try {
    el.click()
  } finally {
    el.setAttribute('href', href)
  }
  return { skippedScript: !NO_OP_SCRIPT.test(href.trim()) }
}
