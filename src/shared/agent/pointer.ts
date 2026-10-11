// The agent's pointer on the page, as Off Grid AI Desktop draws it for web_use
// (desktop src/shared/browser-pointer-visual.ts and browser-driver.ts browserPointerMotion):
// the same arrow, the same glide, a pulse where it presses. So the user watching the tab sees
// what is being done, whether the panel's agent or the desktop's web task is driving.
//
// Pure: where to point and how long to glide. content/agent-pointer.ts only draws it.

import type { ContentPointerRequest } from '../messaging/contracts'
import { refId } from './aria'
import { findById } from './snapshot'

export interface Point {
  readonly x: number
  readonly y: number
}

/** Brand tokens (src/ui/tokens.css): dark fill, light outline, primary glow. */
export const POINTER_VISUAL = {
  width: 20,
  height: 20,
  hotspotX: 3,
  hotspotY: 3,
  fill: '#0a0a0a',
  stroke: '#ffffff',
  strokeWidth: 1.75,
  action: '#34d399',
  glow: '#059669',
  paths: [
    'M12.586 12.586 19 19',
    'M3.688 3.037a.497.497 0 0 0-.651.651l6.5 15.999a.501.501 0 0 0 .947-.062l1.569-6.083a2 2 0 0 1 1.448-1.479l6.124-1.579a.5.5 0 0 0 .063-.947z'
  ]
} as const

/**
 * The arrow as a CSS background image: CSS, not markup, so a page enforcing Trusted Types
 * cannot block it (the desktop's own finding on google.com).
 */
export function pointerImage(): string {
  const v = POINTER_VISUAL
  const paths = v.paths
    .map(
      (d) =>
        `<path d="${d}" fill="${v.fill}" stroke="${v.stroke}" stroke-width="${v.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
    )
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%">${paths}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

const MIN_GLIDE_MS = 120
const MAX_GLIDE_MS = 240

/** How long the pointer glides between two points: the desktop's timing, by distance. */
export function glideMs(from: Point, to: Point): number {
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  if (distance < 2) {
    return 0
  }
  return Math.round(Math.min(MAX_GLIDE_MS, Math.max(MIN_GLIDE_MS, 105 + distance * 0.16)))
}

/** The bar across the top of a page Off Grid AI is driving, with the pointer. */
export const WORKING_BANNER = 'Off Grid AI is working in this tab'

/** Marks the tab icon Off Grid AI put up while it drives the tab. */
export const TAB_ICON_ID = 'offgrid-agent-tab-icon'

/** A page's own tab icon: a <link> whose rel names an icon, other than the one put up here. */
export const isPageIcon = (el: Element): boolean =>
  el.tagName === 'LINK' &&
  el.id !== TAB_ICON_ID &&
  /(^|\s)icon(\s|$)/i.test(el.getAttribute('rel') ?? '')

/** Where the pointer starts on a page it has not been on yet. */
export const POINTER_START: Point = { x: 32, y: 32 }

/** The middle of what it acts on, kept inside the viewport (a tall element's middle may not be). */
export function aimAt(
  rect: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number }
): Point {
  const clamp = (v: number, max: number) => Math.round(Math.min(Math.max(v, 4), max - 4))
  return {
    x: clamp(rect.left + rect.width / 2, viewport.width),
    y: clamp(rect.top + rect.height / 2, viewport.height)
  }
}

/** A request the pointer goes to: an element action, from the panel's agent or the desktop. */
export type PointedRequest = ContentPointerRequest

const PAGE_TOOLS_ON_ELEMENTS = new Set([
  'browser_click',
  'browser_type',
  'browser_select_option',
  'browser_hover'
])

/** The element a request acts on, or null when it acts on none (scroll, a snapshot, a key). */
export function pointerTarget(doc: Document, req: PointedRequest): HTMLElement | null {
  if (req.type === 'agent.act') {
    const a = req.action
    return a.tool === 'click' || a.tool === 'type' || a.tool === 'select'
      ? findById(doc, a.id)
      : null
  }
  if (!PAGE_TOOLS_ON_ELEMENTS.has(req.tool)) {
    return null
  }
  const id = refId(req.args.target ?? req.args.ref)
  return id === null ? null : findById(doc, id)
}

/** Whether the pointer presses there (a pulse), or only arrives (hover). */
export function pointerPresses(req: PointedRequest): boolean {
  return req.type === 'agent.act' || req.tool !== 'browser_hover'
}
