// The in-field vault's DOM: one closed shadow root, so the page can neither style nor read
// it, with an adopted stylesheet and a z-index ceiling (CLAUDE.md "Content-script UI must
// not fight the host page"). Builds elements only; what to show is decided in
// shared/inline/view-model.ts and when, in ./inline.ts.

import type { Notice, Rect } from '@shared/inline/view-model'
import { SUGGEST_COPY } from '@shared/inline/view-model'
import { parseFrameMessage } from '@shared/inline/frame-message'
import {
  SUGGEST_CSS,
  suggestBody,
  type SuggestAction,
  type SuggestContent
} from './inline-suggest-view'

import { LOGO_PATH, LOGO_TRANSFORM, LOGO_VIEWBOX } from './logo-mark'

/** The in-field UI's look. The picker frame (src/picker) draws with it too. */
export const INLINE_CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;
  font: 13px/1.35 Menlo, ui-monospace, SFMono-Regular, monospace; }
.icon { position: fixed; pointer-events: auto; box-sizing: border-box; border: 0; padding: 0;
  border-radius: 5px; background: #059669; cursor: pointer; display: grid; place-items: center;
  box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform 120ms ease, background 120ms ease; }
.icon:hover { background: #047857; transform: scale(1.06); }
.icon svg { width: 14px; height: 14px; }
.list { position: fixed; pointer-events: auto; box-sizing: border-box; overflow: hidden;
  border-radius: 10px; border: 1px solid rgba(0,0,0,.12); background: #fff; color: #111;
  box-shadow: 0 12px 32px rgba(0,0,0,.18); animation: rise 160ms cubic-bezier(.22,1,.36,1); }
@keyframes rise { from { opacity: 0; transform: translateY(-4px); } }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 10px 12px; font-weight: 500; border-bottom: 1px solid rgba(0,0,0,.08); }
.close { border: 0; background: none; cursor: pointer; font: inherit; font-size: 15px;
  color: #555; padding: 0 2px; }
.rows { max-height: 240px; overflow-y: auto; }
.pickerframe { display: block; width: 100%; height: 0; border: 0; background: transparent;
  color-scheme: normal; }
.row { display: flex; align-items: center; gap: 10px; width: 100%; border: 0; background: none;
  padding: 9px 12px; text-align: left; cursor: pointer; font: inherit; color: inherit; }
.row:hover, .row:focus-visible { background: #ecfdf5; outline: none; }
.badge { flex: none; width: 28px; height: 28px; border-radius: 6px; background: #d1fae5;
  color: #065f46; display: grid; place-items: center; font-weight: 500; }
.meta { min-width: 0; }
.title { display: block; color: #666; font-size: 11px; }
.user { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.notice { padding: 12px; color: #333; }
.action { margin-top: 8px; border: 0; border-radius: 6px; background: #059669; color: #fff;
  padding: 6px 10px; font: inherit; cursor: pointer; }
.foot { padding: 8px 12px; border-top: 1px solid rgba(0,0,0,.08); color: #666; font-size: 11px; }
@media (prefers-color-scheme: dark) {
  .list { background: #161616; color: #eee; border-color: rgba(255,255,255,.12); }
  .head, .foot { border-color: rgba(255,255,255,.1); }
  .row:hover, .row:focus-visible { background: rgba(52,211,153,.12); }
  .badge { background: rgba(52,211,153,.18); color: #6ee7b7; }
  .title, .foot, .close { color: #aaa; }
  .notice { color: #ddd; }
}
`

const SVG = 'http://www.w3.org/2000/svg'

/** The Off Grid AI mark, built with DOM calls (no markup strings in a page context). */
function logoIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', LOGO_VIEWBOX)
  const group = document.createElementNS(SVG, 'g')
  group.setAttribute('transform', LOGO_TRANSFORM)
  group.setAttribute('fill', '#fff')
  const mark = document.createElementNS(SVG, 'path')
  mark.setAttribute('d', LOGO_PATH)
  group.append(mark)
  svg.append(group)
  return svg
}

export interface ViewHandlers {
  onIcon(e: MouseEvent): void
  /** The picker frame is done: a login was filled, Esc or its close button. */
  onPickerClose(refocus: boolean): void
  onUnlock(e: MouseEvent): void
  onClose(): void
  onSuggest(action: SuggestAction, e: MouseEvent): void
  /** Escape in the menu: it closes and the field gets focus back. */
  onEscape(): void
  /** Focus left the menu for somewhere else on the page. */
  onLeave(to: EventTarget | null): void
}

export type ListContent =
  /** The saved-logins picker: our extension page in a frame at this URL, with its search box. */
  { readonly picker: string } | { readonly suggest: SuggestContent } | Notice

export interface InlineView {
  showIcon(at: Rect | null): void
  showList(at: Rect, content: ListContent): void
  hideList(): void
  listOpen(): boolean
  /** Move keyboard focus into the open menu: the picker's search box, or its first button. */
  focusFirst(): void
  /**
   * The save offer card at the top right: our extension page in a frame at `url`, which
   * fetches and shows the login itself. The page sees an empty frame it cannot read into.
   */
  showOffer(url: string): void
  hideOffer(): void
  /** True when an event happened inside our UI (the page sees only the host element). */
  owns(target: EventTarget | null): boolean
  /** True while keyboard focus is inside our UI, the picker frame included. */
  hasFocus(): boolean
}

const place = (node: HTMLElement, r: Rect) => {
  node.style.left = `${Math.round(r.left)}px`
  node.style.top = `${Math.round(r.top)}px`
  node.style.width = `${Math.round(r.width)}px`
  node.style.height = `${Math.round(r.height)}px`
}

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  return node
}

/** What each of our buttons does, so a press caught at the window can run it (see guard). */
const ACTIONS = new WeakMap<Element, (e: MouseEvent) => void>()

export function onPress(el: HTMLElement, act: (e: MouseEvent) => void): void {
  ACTIONS.set(el, act)
  el.addEventListener('mousedown', (e) => e.preventDefault())
  el.addEventListener('click', act)
}

/** The view the press guard serves; set when it is created. */
let guarded: { host: HTMLElement; root: ShadowRoot } | null = null

/**
 * Pages often own every click with a window-level capture handler and stop the ones that land
 * outside their app, so a press on our list never reaches its button ("picked it and nothing
 * happened"). So we catch our own presses at the window: keep the field focused, keep the press
 * from the page, and run the button under the pointer with the original, trusted event.
 * Keyboard clicks (detail 0) have no position and reach their button directly.
 *
 * Installed when the content script loads, at document_start, so it is registered before any
 * of the page's window listeners. Those run in registration order, so even a page that calls
 * stopImmediatePropagation there can no longer swallow a pick.
 */
export function installPressGuard(): void {
  const press = (e: MouseEvent) => {
    if (!guarded || e.target !== guarded.host || e.detail === 0) {
      return
    }
    const { root } = guarded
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

function listBody(content: Exclude<ListContent, { picker: string }>, h: ViewHandlers) {
  if ('suggest' in content) {
    return suggestBody({ make, onPress, act: (a, e) => h.onSuggest(a, e) }, content.suggest)
  }
  const notice = make('div', 'notice', content.text)
  if (content.action === 'unlock') {
    const unlock = make('button', 'action', 'Unlock in Off Grid AI Desktop')
    unlock.type = 'button'
    onPress(unlock, (e) => h.onUnlock(e))
    notice.append(document.createElement('br'), unlock)
  }
  return [notice]
}

export function createInlineView(h: ViewHandlers): InlineView {
  const host = document.createElement('offgrid-vault')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(INLINE_CSS + SUGGEST_CSS)
  root.adoptedStyleSheets = [sheet]
  const layer = make('div', 'layer')
  const icon = make('button', 'icon')
  icon.type = 'button'
  icon.title = 'Fill from Off Grid AI vault'
  icon.setAttribute('aria-label', 'Fill from Off Grid AI vault')
  icon.append(logoIcon())
  onPress(icon, (e) => h.onIcon(e))
  const list = make('div', 'list')
  list.setAttribute('role', 'listbox')
  const offer = make('iframe', 'offerframe')
  offer.title = 'Off Grid AI vault'
  const picker = make('iframe', 'pickerframe')
  picker.title = 'Saved logins from your Off Grid AI vault'
  let pickerDrawn = false
  let focusWhenDrawn = false
  const closeFrame: Record<'offer' | 'picker', (refocus: boolean) => void> = {
    offer: () => offer.remove(),
    picker: (refocus) => h.onPickerClose(refocus)
  }
  // Our frames post only their height and when they are done (shared/inline/frame-message.ts).
  // Any other window, the page included, is ignored.
  window.addEventListener('message', (e) => {
    const frame = [offer, picker].find((f) => e.source !== null && e.source === f.contentWindow)
    const m = frame ? parseFrameMessage(e.data) : null
    if (!frame || !m) {
      return
    }
    if (m.offgridFrame === 'size') {
      frame.style.height = `${m.height}px`
      // The picker has drawn: focus asked for before it loaded can land now.
      if (frame === picker) {
        pickerDrawn = true
        if (focusWhenDrawn) {
          focusWhenDrawn = false
          picker.focus()
        }
      }
    } else {
      closeFrame[frame === offer ? 'offer' : 'picker'](m.refocus)
    }
  })
  // Replacing the menu's content drops focus from the button pressed; that is not leaving.
  let rendering = false
  let hiding = false
  list.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      h.onEscape()
    }
  })
  list.addEventListener('focusout', (e) => {
    const to = e.relatedTarget
    if (!rendering && !(to instanceof Node && list.contains(to))) {
      h.onLeave(to)
    }
  })
  /** The picker frame in the list box. Following the field moves it; it never reloads then. */
  const showPicker = (at: Rect, url: string) => {
    if (!(picker.isConnected && picker.src === url)) {
      rendering = true
      picker.style.height = '0px'
      pickerDrawn = false
      focusWhenDrawn = false
      picker.src = url
      list.removeAttribute('role')
      list.removeAttribute('aria-label')
      list.replaceChildren(picker)
      rendering = false
    }
    place(list, { ...at, height: 0 })
    list.style.height = 'auto'
    layer.append(list)
  }
  root.append(layer)
  document.documentElement.append(host)
  guarded = { host, root }

  return {
    showIcon(at) {
      if (!at) {
        icon.remove()
        return
      }
      place(icon, at)
      layer.append(icon)
    },
    showList(at, content) {
      if ('picker' in content) {
        showPicker(at, content.picker)
        return
      }
      const head = make('div', 'head')
      const title = 'suggest' in content ? SUGGEST_COPY.heading : 'Off Grid AI'
      head.append(make('span', '', title))
      list.setAttribute('role', 'dialog')
      list.setAttribute('aria-label', title)
      const focused = (root.activeElement as HTMLElement | null)?.dataset.action
      const close = make('button', 'close', '×')
      close.type = 'button'
      close.setAttribute('aria-label', 'Close')
      onPress(close, () => h.onClose())
      head.append(close)
      rendering = true
      list.replaceChildren(head, ...listBody(content, h))
      place(list, { ...at, height: 0 })
      list.style.height = 'auto'
      layer.append(list)
      if (focused) {
        list.querySelector<HTMLElement>(`[data-action="${focused}"]`)?.focus()
      }
      rendering = false
    },
    focusFirst() {
      if (picker.isConnected) {
        // The frame puts focus in its search box as it gets focus (src/picker). Before it has
        // drawn there is no box yet, so focus waits for its first height.
        if (pickerDrawn) {
          picker.focus()
        } else {
          focusWhenDrawn = true
        }
        return
      }
      list.querySelector<HTMLElement>('button:not(.close)')?.focus()
    },
    showOffer(url) {
      if (offer.isConnected && offer.src === url) {
        return
      }
      offer.style.height = '0px'
      offer.src = url
      layer.append(offer)
    },
    hideOffer() {
      offer.remove()
    },
    hideList() {
      // Removing the menu blurs the button in it, and that focusout asks to hide it again.
      if (!list.isConnected || hiding) {
        return
      }
      hiding = true
      try {
        list.remove()
      } finally {
        hiding = false
      }
    },
    listOpen() {
      return list.isConnected
    },
    owns(target) {
      return target === host
    },
    hasFocus() {
      return document.activeElement === host
    }
  }
}
