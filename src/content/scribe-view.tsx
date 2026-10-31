// Scribe's DOM on the page: one closed shadow root, so the page can neither read nor restyle it.
// The badge, issue card and rewrite picker are the ui-library's Scribe components (the same look
// as the desktop overlays, the app and Notes), mounted with their stylesheet adopted. Underlines
// are plain divs that take no pointer events, so typing and clicking in the box are never blocked.
// Builds and places elements only: what to show is decided in ./scribe.ts and shared/writing.

import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { Button } from '@offgrid/operator-ui/operator/button'
import {
  FieldBadge,
  ImproveChip,
  IssueCard,
  RewritePicker,
  SCRIBE_CSS,
  ScribePresence,
  ScribeRoot,
  type FieldBadgeProps,
  type ImproveChipProps,
  type IssueCardProps,
  type RewritePickerProps
} from '@offgrid/operator-ui/scribe'
import { cardRect, type Rect } from '@shared/writing/geometry'
import type { IssueCategory } from '@shared/writing/issue'
import { parseFrameMessage } from '@shared/inline/frame-message'
import { INLINE_TOKENS } from '@shared/inline/tokens'
import { guardPresses } from './press-guard'

const CARD_WIDTH = 320
/** A press or key in our UI counts as the person's for this long (see `gesture`). */
const GESTURE_MS = 1500

const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; }
.line { position: fixed; border-radius: 1px; opacity: .85; animation: og-fade 160ms ease-out; }
.line.correct { background: var(--og-error); }
.line.advice { background: var(--og-info); }
@keyframes og-fade { from { opacity: 0; } }
.badge, .card, .chip { position: fixed; pointer-events: auto; }
.card { width: ${CARD_WIDTH}px; }
.cardbox { overflow: hidden; }
.cardbox > .ogs-card.ogs-surface { box-shadow: none; background: transparent; border-radius: 0;
  -webkit-backdrop-filter: none; backdrop-filter: none; }
.foot { display: flex; gap: var(--og-space-xs); justify-content: flex-end;
  padding: 0 var(--og-space-sm) var(--og-space-sm); border-top: 1px solid var(--og-border); }
.access { display: block; width: 100%; height: 0; border: 0; background: transparent; color-scheme: normal; }
@media (prefers-reduced-motion: reduce) { .line { animation: none; } }
`

export interface Underline {
  readonly rect: Rect
  readonly category: IssueCategory
}

export interface FooterButton {
  readonly label: string
  readonly act: () => void
}

export type CardModel =
  | {
      readonly kind: 'issue'
      readonly props: IssueCardProps
      readonly foot?: readonly FooterButton[]
    }
  | {
      readonly kind: 'rewrite'
      readonly props: RewritePickerProps
      /** Under its paragraph, as wide as the box. */
      readonly inline?: boolean
    }
  /** "Check writing on every site": our extension page, which alone may ask for the grant. */
  | { readonly kind: 'access'; readonly frame: string; readonly onClose: () => void }

export interface ViewModel {
  readonly badge: { readonly at: Rect; readonly props: FieldBadgeProps } | null
  /** The Improve chip at its paragraph's right edge. */
  readonly chip: { readonly at: Rect; readonly props: ImproveChipProps } | null
  readonly card: { readonly at: Rect; readonly key: string; readonly body: CardModel } | null
}

export interface ScribeView {
  /** A hidden box in our root for measuring a plain field's text. */
  mirrorHost(): HTMLElement
  underline(lines: readonly Underline[]): void
  render(model: ViewModel): void
  model(): ViewModel
  /** True when a real press or key inside our UI just happened: the page cannot fake one. */
  gesture(): boolean
  owns(target: EventTarget | null): boolean
  /** Follow a link from a press in our UI: the app's own scheme, which leaves the page as it is. */
  follow(url: string): void
}

const EMPTY: ViewModel = { badge: null, card: null, chip: null }

const placeLine = (node: HTMLElement, r: Rect) => {
  node.style.left = `${Math.round(r.left)}px`
  node.style.top = `${Math.round(r.top)}px`
  node.style.width = `${Math.round(r.width)}px`
  node.style.height = `${Math.round(r.height)}px`
}

function AccessFrame(props: { readonly src: string; readonly onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  useLayoutEffect(() => {
    // The frame posts its height and when it is done; any other window is ignored.
    const onMessage = (e: MessageEvent) => {
      const m = e.source === frame.current?.contentWindow ? parseFrameMessage(e.data) : null
      if (m?.offgridFrame === 'size' && frame.current) {
        frame.current.style.height = `${m.height}px`
      } else if (m?.offgridFrame === 'close') {
        props.onClose()
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [props])
  return (
    <div className="ogs-card ogs-surface">
      <iframe ref={frame} className="access" title="Off Grid AI writing" src={props.src} />
    </div>
  )
}

export function CardBody({ body }: { readonly body: CardModel }) {
  switch (body.kind) {
    case 'issue':
      return (
        // One surface holds the card and its footer, so the footer never sits on the page.
        <div className="cardbox ogs-surface">
          <IssueCard {...body.props} />
          {body.foot && (
            <div className="foot">
              {body.foot.map((b) => (
                <Button key={b.label} className="ogs-btn" onClick={b.act}>
                  {b.label}
                </Button>
              ))}
            </div>
          )}
        </div>
      )
    case 'rewrite':
      return <RewritePicker {...body.props} />
    case 'access':
      return <AccessFrame src={body.frame} onClose={body.onClose} />
  }
}

/** The card beside its anchor, below it or above when there is no room, inside the viewport. */
/** The inline picker is as wide as its box, within reason. */
const MAX_INLINE_WIDTH = 560

function Card(props: { readonly at: Rect; readonly body: CardModel }) {
  const box = useRef<HTMLDivElement>(null)
  const inline = props.body.kind === 'rewrite' && props.body.inline === true
  const width = inline ? Math.min(props.at.width, MAX_INLINE_WIDTH) : CARD_WIDTH
  useLayoutEffect(() => {
    const node = box.current
    if (!node) {
      return
    }
    const place = () => {
      const size = { width, height: node.offsetHeight }
      const r = cardRect(props.at, size, { width: innerWidth, height: innerHeight })
      node.style.left = `${Math.round(r.left)}px`
      node.style.top = `${Math.round(r.top)}px`
    }
    place()
    const grow = new ResizeObserver(place)
    grow.observe(node)
    return () => grow.disconnect()
  }, [props.at, width])
  return (
    <div ref={box} className="card" style={{ width }}>
      <CardBody body={props.body} />
    </div>
  )
}

function Overlay(props: { readonly store: Store }) {
  const model = useSyncExternalStore(props.store.subscribe, props.store.get)
  const { badge, card, chip } = model
  return (
    <ScribeRoot injectStyles={false}>
      {badge && (
        <div
          className="badge"
          style={{ right: innerWidth - badge.at.left - badge.at.width, top: badge.at.top }}
        >
          <FieldBadge {...badge.props} />
        </div>
      )}
      {chip && (
        <div className="chip" style={{ left: chip.at.left, top: chip.at.top }}>
          <ImproveChip {...chip.props} />
        </div>
      )}
      <ScribePresence>
        {card && <Card key={card.key} at={card.at} body={card.body} />}
      </ScribePresence>
    </ScribeRoot>
  )
}

interface Store {
  get(): ViewModel
  set(next: ViewModel): void
  subscribe(listener: () => void): () => void
}

function createStore(): Store {
  let current = EMPTY
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    set(next) {
      current = next
      listeners.forEach((l) => l())
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

export function createScribeView(): ScribeView {
  const host = document.createElement('offgrid-scribe')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(INLINE_TOKENS + SCRIBE_CSS + CSS)
  root.adoptedStyleSheets = [sheet]
  const layer = document.createElement('div')
  layer.className = 'layer'
  const lines = document.createElement('div')
  const measure = document.createElement('div')
  const ui = document.createElement('div')
  layer.append(lines, measure, ui)
  root.append(layer)
  document.documentElement.append(host)
  guardPresses(host, root, true)

  // Events inside a closed root come only from the person or from us; a page can dispatch on
  // the host, but never on what is inside it.
  let pressedAt = 0
  for (const type of ['pointerdown', 'keydown'] as const) {
    root.addEventListener(type, (e) => (pressedAt = e.isTrusted ? Date.now() : pressedAt), true)
  }

  const store = createStore()
  createRoot(ui).render(<Overlay store={store} />)

  return {
    mirrorHost: () => measure,
    underline(next) {
      lines.replaceChildren(
        ...next.map((u) => {
          const line = document.createElement('div')
          const correct =
            u.category === 'spelling' || u.category === 'grammar' || u.category === 'punctuation'
          line.className = `line ${correct ? 'correct' : 'advice'}`
          placeLine(line, u.rect)
          return line
        })
      )
    },
    render: (model) => store.set(model),
    model: () => store.get(),
    gesture: () => Date.now() - pressedAt < GESTURE_MS,
    owns: (target) => target === host,
    follow(url) {
      const link = document.createElement('a')
      link.href = url
      layer.append(link)
      link.click()
      link.remove()
    }
  }
}
