// Which other extensions have a frame in a tab. Chrome drops an extension's debugger the moment
// another extension's frame is in the tab (reason target_closed) and refuses it back until the
// frame goes. Those frames often sit in closed shadow roots a page script cannot see, so this
// runs in the content-script world, which can open them (chrome.dom.openOrClosedShadowRoot).
//
// Self-contained on purpose: chrome.scripting.executeScript sends the function's source to the
// tab, so it can use nothing from outside its own body. Returns extension ids only, never URLs.

export function foreignFrameExtensions(ownId: string): string[] {
  const g = globalThis as unknown as {
    chrome?: { dom?: { openOrClosedShadowRoot?: (el: Element) => ShadowRoot | null } }
  }
  // Throws on some elements; one element must not end the scan (found live: the scan reported
  // nothing while LastPass's frame sat in a closed shadow root).
  const open = (el: Element): ShadowRoot | null => {
    try {
      return g.chrome?.dom?.openOrClosedShadowRoot?.(el) ?? el.shadowRoot
    } catch {
      return el.shadowRoot
    }
  }
  const ids = new Set<string>()
  const walk = (root: ParentNode): void => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      const src = el.getAttribute('src') ?? el.getAttribute('data') ?? ''
      const id = /^chrome-extension:\/\/([a-p]{32})\//.exec(src)?.[1]
      if (id && id !== ownId) {
        ids.add(id)
      }
      const shadow = open(el)
      if (shadow) {
        walk(shadow)
      }
    }
  }
  walk(document)
  return [...ids]
}

/** Extensions known to keep a frame in pages, by id, as people know them. */
const KNOWN_EXTENSIONS: Readonly<Record<string, string>> = {
  hdokiejnpimakedhajhdlcegeplioahd: 'LastPass',
  nngceckbapebfimnlniiiahkandclblb: 'Bitwarden',
  aeblfdkhhhdcdjpifhhbdiojplfjncoa: '1Password',
  fdjamakpfbbddfjaooikfcpapjohcfmg: 'Dashlane',
  kbfnbcaeplbcioakkpcpgfkobkghlhen: 'Grammarly'
}

/** The extensions by name where known, by id otherwise. */
export const extensionNames = (ids: readonly string[]): string[] =>
  ids.map((id) => KNOWN_EXTENSIONS[id] ?? `extension ${id}`)

/**
 * Removes other extensions' frames from the page, including from closed shadow roots, and says
 * how many went. Chrome refuses our debugger while one is in the tab (LastPass keeps its in-field
 * menu frame on sign-in pages); this is what playwriter and shuvgeist do before attaching again.
 * The extension puts its frame back when it needs it. Self-contained, as foreignFrameExtensions.
 */
export function removeForeignFrames(ownId: string): number {
  const g = globalThis as unknown as {
    chrome?: { dom?: { openOrClosedShadowRoot?: (el: Element) => ShadowRoot | null } }
  }
  const open = (el: Element): ShadowRoot | null => {
    try {
      return g.chrome?.dom?.openOrClosedShadowRoot?.(el) ?? el.shadowRoot
    } catch {
      return el.shadowRoot
    }
  }
  const foreign: Element[] = []
  const walk = (root: ParentNode): void => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      const src = el.getAttribute('src') ?? el.getAttribute('data') ?? ''
      const id = /^chrome-extension:\/\/([a-p]{32})\//.exec(src)?.[1]
      if (id && id !== ownId && /^(IFRAME|FRAME|EMBED|OBJECT)$/.test(el.tagName)) {
        foreign.push(el)
      }
      const shadow = open(el)
      if (shadow) {
        walk(shadow)
      }
    }
  }
  walk(document)
  for (const el of foreign) {
    el.remove()
  }
  return foreign.length
}

/** A frame or target that belongs to another extension. */
export function isForeignExtensionUrl(url: unknown, ownId: string): boolean {
  const id = typeof url === 'string' ? /^chrome-extension:\/\/([a-p]{32})\//.exec(url)?.[1] : null
  return Boolean(id && id !== ownId)
}

/** Unique extension ids from successful frame scans; missing results contribute nothing. */
export function foreignFrameIds(results: readonly { result?: unknown }[]): string[] {
  return [...new Set(results.flatMap(({ result }) => (Array.isArray(result) ? result : [])))]
}

/** Total removals from successful frame scans; missing results contribute nothing. */
export function foreignFrameCount(results: readonly { result?: unknown }[]): number {
  return results.reduce((sum, { result }) => sum + (typeof result === 'number' ? result : 0), 0)
}
