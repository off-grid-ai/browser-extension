// Our own presses, caught at the window before the page's handlers: the in-field vault's buttons
// run from here (./inline-view.ts), and Scribe's React UI keeps the page's field focused. Split
// from inline-view so each file stays within its size cap. A shell, behaviour-tested.

/** What each of our buttons does, so a press caught at the window can run it (see guard). */
const ACTIONS = new WeakMap<Element, (e: MouseEvent) => void>()

export function onPress(el: HTMLElement, act: (e: MouseEvent) => void): void {
  ACTIONS.set(el, act)
  el.addEventListener('mousedown', (e) => e.preventDefault())
  el.addEventListener('click', act)
}

/**
 * The views the press guard serves; each added when created. A `soft` view (Scribe's React UI)
 * keeps the page's field focused but lets the press through to its own handlers, which the
 * guard cannot run for it.
 */
const guarded: Array<{ host: HTMLElement; root: ShadowRoot; soft?: boolean }> = []

/** Let the press guard serve another of our closed shadow roots. */
export function guardPresses(host: HTMLElement, root: ShadowRoot, soft = false): void {
  guarded.push({ host, root, soft })
}

/**
 * Pages often own every click with a window-level capture handler and stop the ones that land
 * outside their app, so a press on our list never reaches its button ("picked it and nothing
 * happened"). So we catch our own presses at the window: keep the field focused, keep the press
 * from the page, and run the button under the pointer with the original, trusted event.
 * Keyboard clicks (detail 0) have no position: they run the focused button the same way, since
 * the page's window handler would stop them before they reach it.
 *
 * Installed when the content script loads, at document_start, so it is registered before any
 * of the page's window listeners. Those run in registration order, so even a page that calls
 * stopImmediatePropagation there can no longer swallow a pick.
 */
/** A keyboard click on one of our buttons: run it, as the page would otherwise stop it. */
function keyboardClick(root: ShadowRoot, e: MouseEvent): void {
  const button = root.activeElement?.closest('button')
  const act = button ? ACTIONS.get(button) : undefined
  if (act) {
    e.stopImmediatePropagation()
    act(e)
  }
}

export function installPressGuard(): void {
  const press = (e: MouseEvent) => {
    const view = guarded.find((g) => g.host === e.target)
    if (!view) {
      return
    }
    if (e.detail === 0) {
      if (e.type === 'click' && !view.soft) {
        keyboardClick(view.root, e)
      }
      return
    }
    if (view.soft) {
      if (e.type === 'mousedown') {
        e.preventDefault()
      }
      return
    }
    const { root } = view
    e.stopImmediatePropagation()
    if (e.type !== 'click') {
      e.preventDefault()
      return
    }
    const button = root.elementFromPoint(e.clientX, e.clientY)?.closest('button')
    const act = button ? ACTIONS.get(button) : undefined
    act?.(e)
  }
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const) {
    window.addEventListener(type, press as EventListener, true)
  }
}
