// Draws the agent's pointer on the page, and a bar across the top saying Off Grid AI is working
// here (the browser's own "is debugging this browser" bar needs the debugger, which this
// extension does not ask for). Where the pointer goes and how long it glides are decided in
// shared/agent/pointer.ts. One closed shadow root above the page with a z-index ceiling, so the
// page can neither restyle it nor read it (CLAUDE.md "Content-script UI must not fight the host
// page"). A shell: excluded from coverage, covered by e2e.

import {
  glideMs,
  pointerImage,
  POINTER_START,
  POINTER_VISUAL,
  WORKING_BANNER,
  isPageIcon,
  TAB_ICON_ID,
  type Point
} from '@shared/agent/pointer'
import { makesHtmlElements } from '@shared/dom/html-document'
import { LOGO_TAB_ICON } from './logo-mark'
import { INLINE_TOKENS } from '@shared/inline/tokens'

/** A run that never says it ended (a desktop task left open) still clears its pointer. */
const IDLE_HIDE_MS = 60_000

const v = POINTER_VISUAL
const CSS = `${INLINE_TOKENS}
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; }
.cursor { position: fixed; left: 0; top: 0; width: ${v.width}px; height: ${v.height}px;
  will-change: transform; background: ${pointerImage()} no-repeat; background-size: 100% 100%;
  filter: drop-shadow(0 0 5px ${v.glow}) drop-shadow(0 1px 1px rgb(0 0 0 / .5));
  transition: opacity 200ms ease; }
.marker { position: fixed; left: 0; top: 0; width: 14px; height: 14px; margin: -7px 0 0 -7px;
  box-sizing: border-box; border: 2px solid ${v.action}; border-radius: 9999px;
  box-shadow: 0 0 0 2px ${v.stroke}, 0 0 7px ${v.glow}; }
.pulse { position: fixed; width: 8px; height: 8px; margin: -4px 0 0 -4px; box-sizing: border-box;
  border: 1.5px solid ${v.action}; border-radius: 9999px; }
.hidden { opacity: 0; }
.banner { position: fixed; top: var(--og-space-sm); left: 50%; transform: translateX(-50%); display: flex;
  align-items: center; gap: var(--og-space-sm); padding: var(--og-space-sm) var(--og-space-md); border-radius: 9999px;
  background: rgb(var(--og-rgb-background) / .92); color: var(--og-text);
  border: 1px solid rgb(var(--og-rgb-primary) / .45);
  box-shadow: 0 6px 24px rgb(0 0 0 / .25); white-space: nowrap;
  font: 500 var(--og-type-h3-size)/1.2 Menlo, ui-monospace, SFMono-Regular, monospace;
  animation: drop 220ms cubic-bezier(.22,1,.36,1); }
.dot { width: 7px; height: 7px; border-radius: 9999px; background: ${v.action};
  box-shadow: 0 0 6px ${v.action}; animation: beat 1.4s ease-in-out infinite; }
@keyframes drop { from { opacity: 0; transform: translate(-50%, -6px); } }
@keyframes beat { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .banner, .dot { animation: none; } }
`

interface Layer {
  host: HTMLElement
  root: ShadowRoot
  cursor: HTMLElement
  marker: HTMLElement | null
}

let layer: Layer | null = null
let at: Point = POINTER_START
let idle = 0

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Null on an SVG or XML page: it cannot host the shadow root, so the pointer stays away. */
function mount(): Layer | null {
  if (layer?.host.isConnected) {
    return layer
  }
  if (!makesHtmlElements(document)) {
    return null
  }
  const host = document.createElement('offgrid-agent-pointer')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(CSS)
  root.adoptedStyleSheets = [sheet]
  const box = document.createElement('div')
  box.className = 'layer'
  const cursor = document.createElement('div')
  cursor.className = 'cursor'
  cursor.setAttribute('aria-hidden', 'true')
  const banner = document.createElement('div')
  banner.className = 'banner'
  banner.setAttribute('role', 'status')
  const dot = document.createElement('span')
  dot.className = 'dot'
  banner.append(dot, document.createTextNode(WORKING_BANNER))
  box.append(banner, cursor)
  root.append(box)
  document.documentElement.append(host)
  markTab()
  layer = { host, root, cursor, marker: null }
  place(layer.cursor, at, 0)
  return layer
}

function place(cursor: HTMLElement, p: Point, ms: number) {
  cursor.style.transition =
    ms > 0 ? `transform ${ms}ms cubic-bezier(.45,0,.55,1), opacity 200ms ease` : ''
  cursor.style.transform = `translate3d(${p.x - v.hotspotX}px,${p.y - v.hotspotY}px,0)`
}

function pulse(l: Layer, p: Point) {
  const ring = document.createElement('div')
  ring.className = 'pulse'
  ring.style.left = `${p.x}px`
  ring.style.top = `${p.y}px`
  l.root.querySelector('.layer')?.append(ring)
  if (reduceMotion() || !ring.animate) {
    window.setTimeout(() => ring.remove(), 80)
    return
  }
  ring
    .animate(
      [
        { transform: 'scale(.55)', opacity: 1 },
        { transform: 'scale(2)', opacity: 0 }
      ],
      {
        duration: 320,
        easing: 'ease-out'
      }
    )
    .finished.finally(() => ring.remove())
}

/**
 * Shows the pointer where it last was, or at its starting corner on a page it has not been
 * on: the agent is working here. The desktop shows its cursor the same way, from the first
 * step on a page rather than the first click.
 */
export function showPointer(): void {
  const l = mount()
  if (!l) {
    return
  }
  l.cursor.classList.remove('hidden')
  window.clearTimeout(idle)
  idle = window.setTimeout(hidePointer, IDLE_HIDE_MS)
}

/** Glides to `to` and, for a press, pulses there and marks it; resolves once it has arrived. */
export async function pointTo(to: Point, press: boolean): Promise<void> {
  const l = mount()
  if (!l) {
    return
  }
  l.cursor.classList.remove('hidden')
  const ms = reduceMotion() ? 0 : glideMs(at, to)
  place(l.cursor, to, ms)
  at = to
  await new Promise((resolve) => window.setTimeout(resolve, ms))
  if (press) {
    pulse(l, to)
    if (!l.marker) {
      l.marker = document.createElement('div')
      l.marker.className = 'marker'
      l.root.querySelector('.layer')?.append(l.marker)
    }
    l.marker.style.transform = `translate3d(${to.x}px,${to.y}px,0)`
  }
  window.clearTimeout(idle)
  idle = window.setTimeout(hidePointer, IDLE_HIDE_MS)
}

/** The run is over: the pointer and its marker leave the page. */
export function hidePointer(): void {
  window.clearTimeout(idle)
  layer?.host.remove()
  layer = null
  unmarkTab()
}

let iconWatch: MutationObserver | null = null
/** The page's own tab icons, put back when Off Grid AI is done with the tab. */
let pageIcons: Element[] = []

/** The tab strip shows it too: the tab's icon is the Off Grid AI mark while it drives the tab. */
function markTab(): void {
  setTabIcon()
  iconWatch ??= new MutationObserver(() => setTabIcon())
  iconWatch.observe(document.head ?? document.documentElement, { childList: true, subtree: true })
}

function setTabIcon(): void {
  const head = document.head ?? document.documentElement
  const own = Array.from(head.querySelectorAll('link')).filter(isPageIcon)
  for (const el of own) {
    pageIcons.push(el)
    el.remove()
  }
  if (!document.getElementById(TAB_ICON_ID)) {
    const icon = document.createElement('link')
    icon.id = TAB_ICON_ID
    icon.rel = 'icon'
    icon.href = LOGO_TAB_ICON
    head.append(icon)
  }
}

function unmarkTab(): void {
  iconWatch?.disconnect()
  document.getElementById(TAB_ICON_ID)?.remove()
  const head = document.head ?? document.documentElement
  for (const el of pageIcons) {
    head.append(el)
  }
  pageIcons = []
}
