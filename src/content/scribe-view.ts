// Scribe's DOM on the page: one closed shadow root, so the page can neither read nor restyle it,
// with an adopted stylesheet and a z-index ceiling, like the in-field vault (./inline-view.ts).
// Underlines take no pointer events, so typing and clicking in the box are never blocked; the
// badge and the card are buttons, caught first by the press guard. Builds elements only: what
// to show is decided in ./scribe.ts and shared/writing.

import { INLINE_TOKENS } from '@shared/inline/tokens'
import { parseFrameMessage } from '@shared/inline/frame-message'
import { BADGE, cardRect, type Rect } from '@shared/writing/geometry'
import type { IssueCategory } from '@shared/writing/issue'
import { SUGGEST_CSS } from './inline-suggest-view'
import { guardPresses, make, onPress } from './inline-view'
import { LOGO_PATH, LOGO_TRANSFORM, LOGO_VIEWBOX } from './logo-mark'

const CSS = `${INLINE_TOKENS}${SUGGEST_CSS}
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646;
  font: var(--og-type-h3-size)/1.35 Menlo, ui-monospace, SFMono-Regular, monospace; }
.line { position: fixed; border-radius: 1px; opacity: .85; animation: fade 160ms ease-out; }
.line.spelling, .line.grammar { background: var(--og-error); }
.line.clarity, .line.style, .line.tone { background: var(--og-info); }
@keyframes fade { from { opacity: 0; } }
.badge { position: fixed; pointer-events: auto; box-sizing: border-box; height: ${BADGE}px; min-width: ${BADGE}px;
  border: 0; border-radius: 999px; padding: 0 6px; display: inline-flex; align-items: center; gap: 4px;
  background: var(--og-primary); color: var(--og-background); font: inherit; font-size: var(--og-type-meta-size);
  cursor: pointer; box-shadow: 0 0 0 1px rgb(0 0 0 / .08), 0 1px 3px rgb(0 0 0 / .18);
  transition: transform 120ms ease, background 120ms ease; }
.badge:hover { background: var(--og-primary-dark); transform: scale(1.04); }
.badge.clean { background: var(--og-surface); color: var(--og-primary-dark); }
.badge.away { background: var(--og-surface); color: var(--og-text-secondary); }
.badge svg { width: 12px; height: 12px; flex: none; }
.card { position: fixed; pointer-events: auto; box-sizing: border-box; width: 300px; max-height: 360px; overflow-y: auto;
  border-radius: 10px; border: 1px solid var(--og-border-light); background: var(--og-background); color: var(--og-text);
  box-shadow: 0 12px 32px rgb(0 0 0 / .18); animation: rise 160ms cubic-bezier(.22,1,.36,1); }
@keyframes rise { from { opacity: 0; transform: translateY(-4px); } }
.cardhead { display: flex; align-items: center; justify-content: space-between; gap: var(--og-space-sm);
  padding: var(--og-space-sm) var(--og-space-md) 0; font-size: var(--og-type-label-size); text-transform: uppercase;
  letter-spacing: .04em; color: var(--og-text-secondary); }
.close { border: 0; background: none; cursor: pointer; font: inherit; color: var(--og-text-secondary); padding: 0 var(--og-space-xs); }
.msg { padding: var(--og-space-xs) var(--og-space-md) var(--og-space-sm); }
.fixes { display: flex; flex-wrap: wrap; gap: var(--og-space-xs); padding: 0 var(--og-space-md) var(--og-space-sm); }
.options { display: grid; gap: var(--og-space-xs); padding: 0 var(--og-space-md) var(--og-space-sm); }
.option { text-align: left; white-space: pre-wrap; }
.accessframe { display: block; width: 100%; height: 0; border: 0; background: transparent; color-scheme: normal; }
@media (prefers-reduced-motion: reduce) { .line, .card { animation: none; } .badge { transition: none; } }
`

const SVG = 'http://www.w3.org/2000/svg'

function logo(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', LOGO_VIEWBOX)
  const group = document.createElementNS(SVG, 'g')
  group.setAttribute('transform', LOGO_TRANSFORM)
  group.setAttribute('fill', 'currentColor')
  const mark = document.createElementNS(SVG, 'path')
  mark.setAttribute('d', LOGO_PATH)
  group.append(mark)
  svg.append(group)
  return svg
}

const place = (node: HTMLElement, r: Rect) => {
  node.style.left = `${Math.round(r.left)}px`
  node.style.top = `${Math.round(r.top)}px`
  node.style.width = `${Math.round(r.width)}px`
  node.style.height = `${Math.round(r.height)}px`
}

export interface BadgeLook {
  readonly at: Rect
  readonly label: string
  /** Visible text: the count, or the away line. Empty shows the mark only. */
  readonly text: string
  readonly tone: 'issues' | 'clean' | 'away'
}

export interface Underline {
  readonly rect: Rect
  readonly category: IssueCategory
}

/** One card button: its label, whether it is the primary one, and what it does. */
export interface CardButton {
  readonly label: string
  readonly primary?: boolean
  readonly wide?: boolean
  readonly act: (e: MouseEvent) => void
}

export interface CardContent {
  readonly head: string
  readonly message?: string
  /** Shown as a row of chips (fixes) or as full-width options (rewrites). */
  readonly buttons?: readonly CardButton[]
  readonly options?: readonly CardButton[]
  /** Footer links: Wrong, Add to dictionary, Not on this site, Review all. */
  readonly links?: readonly CardButton[]
  /** An extension page to frame below the message (the access button). */
  readonly frame?: string
}

export interface ScribeView {
  /** A hidden box in our root for measuring a plain field's text. */
  mirrorHost(): HTMLElement
  underline(lines: readonly Underline[]): void
  badge(look: BadgeLook | null): void
  showCard(anchor: Rect, content: CardContent): void
  hideCard(): void
  cardOpen(): boolean
  /** The badge's rect when shown. */
  badgeAt(): Rect | null
  owns(target: EventTarget | null): boolean
}

function button(b: CardButton, cls: string): HTMLButtonElement {
  const el = make('button', `btn${b.primary ? ' primary' : ''} ${cls}`, b.label)
  el.type = 'button'
  onPress(el, b.act)
  return el
}

function cardBody(c: CardContent, close: () => void): HTMLElement[] {
  const head = make('div', 'cardhead')
  const x = make('button', 'close', '×')
  x.type = 'button'
  x.setAttribute('aria-label', 'Close')
  onPress(x, close)
  head.append(make('span', '', c.head), x)
  const out: HTMLElement[] = [head]
  if (c.message) {
    out.push(make('div', 'msg', c.message))
  }
  if (c.buttons?.length) {
    const row = make('div', 'fixes')
    row.append(...c.buttons.map((b) => button(b, '')))
    out.push(row)
  }
  if (c.options?.length) {
    const list = make('div', 'options')
    list.append(...c.options.map((b) => button(b, 'option')))
    out.push(list)
  }
  for (const link of c.links ?? []) {
    const el = make('button', 'link', link.label)
    el.type = 'button'
    onPress(el, link.act)
    out.push(el)
  }
  return out
}

export function createScribeView(
  onClose: () => void,
  onBadge: (e: MouseEvent) => void
): ScribeView {
  const host = document.createElement('offgrid-scribe')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(CSS)
  root.adoptedStyleSheets = [sheet]
  const layer = make('div', 'layer')
  const lines = make('div', '')
  const measure = make('div', '')
  const badge = make('button', 'badge')
  badge.type = 'button'
  onPress(badge, onBadge)
  const card = make('div', 'card')
  card.setAttribute('role', 'dialog')
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  })
  let frame: HTMLIFrameElement | null = null
  let anchor: Rect | null = null
  // The access frame posts its height and when it is done; any other window is ignored.
  window.addEventListener('message', (e) => {
    const m = frame && e.source === frame.contentWindow ? parseFrameMessage(e.data) : null
    if (!m || !frame) {
      return
    }
    if (m.offgridFrame === 'size') {
      frame.style.height = `${m.height}px`
      reposition()
    } else {
      onClose()
    }
  })
  const reposition = () => {
    if (anchor && card.isConnected) {
      const size = { width: 300, height: card.offsetHeight }
      place(card, {
        ...cardRect(anchor, size, { width: innerWidth, height: innerHeight }),
        height: 0
      })
      card.style.height = 'auto'
    }
  }
  layer.append(lines, measure)
  root.append(layer)
  document.documentElement.append(host)
  guardPresses(host, root)

  return {
    mirrorHost: () => measure,
    underline(next) {
      lines.replaceChildren(
        ...next.map((u) => {
          const line = make('div', `line ${u.category}`)
          place(line, u.rect)
          return line
        })
      )
    },
    badge(look) {
      if (!look) {
        badge.remove()
        return
      }
      badge.className = `badge ${look.tone === 'issues' ? '' : look.tone}`
      badge.setAttribute('aria-label', look.label)
      badge.title = look.label
      badge.replaceChildren(logo(), ...(look.text ? [make('span', '', look.text)] : []))
      place(badge, { ...look.at, width: 0 })
      badge.style.width = 'auto'
      layer.append(badge)
      // Grown to fit its text, it keeps its right edge on the field's corner.
      badge.style.left = `${Math.round(look.at.left + look.at.width - badge.offsetWidth)}px`
    },
    showCard(at, content) {
      anchor = at
      card.setAttribute('aria-label', content.head)
      card.replaceChildren(...cardBody(content, onClose))
      frame = null
      if (content.frame) {
        frame = make('iframe', 'accessframe')
        frame.title = content.head
        frame.src = content.frame
        card.append(frame)
      }
      layer.append(card)
      reposition()
    },
    hideCard() {
      card.remove()
      frame = null
      anchor = null
    },
    cardOpen: () => card.isConnected,
    badgeAt() {
      if (!badge.isConnected) {
        return null
      }
      const r = badge.getBoundingClientRect()
      return { left: r.left, top: r.top, width: r.width, height: r.height }
    },
    owns: (target) => target === host
  }
}
