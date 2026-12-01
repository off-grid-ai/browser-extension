// Scribe's DOM on the page: one closed shadow root, so the page can neither read nor restyle it.
// The badge, issue card and rewrite picker are the ui-library's Scribe components (the same look
// as the desktop overlays, the app and Notes), mounted with their stylesheet adopted. Underlines
// are plain divs that take no pointer events, so typing and clicking in the box are never blocked.
// Builds and places elements only: what to show is decided in ./scribe.ts and shared/writing.

import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import {
  FieldBadge,
  ImproveChip,
  IssueCard,
  RewritePicker,
  SCRIBE_CSS,
  SelectionChip,
  ScribePresence,
  ScribeRoot,
  scribeConductor,
  type FieldBadgeProps,
  type ImproveChipProps,
  type IssueCardProps,
  type RewritePickerProps,
  type SelectionChipProps,
  type ScribeAnchor
} from '@offgrid/operator-ui/scribe'
import { anchorRight, cardRect, centreOf, type Rect } from '@shared/writing/geometry'
import { scribeWords } from '@shared/writing/scribe-words'
import { messageFromFrame } from '@shared/inline/frame-message'
import { guardPresses } from './press-guard'
import { createUnderlines, type Underline } from './scribe-underlines'

export type { Underline } from './scribe-underlines'

const CARD_WIDTH = 320
/** A press or key in our UI counts as the person's for this long (see `gesture`). */
const GESTURE_MS = 1500

const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; }
.badge, .card, .chip, .selchip { position: fixed; pointer-events: auto; }
.card { width: ${CARD_WIDTH}px; }
.access { display: block; width: 100%; height: 0; border: 0; background: transparent; color-scheme: normal; }
`

export type CardModel =
  | { readonly kind: 'issue'; readonly props: IssueCardProps }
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
  /** The Improve chip at its paragraph's right edge, anchored by its right side. */
  readonly chip: { readonly at: Rect; readonly props: ImproveChipProps } | null
  /** "Rewrite" by the selection's end, while text is selected in the box. */
  readonly selection: { readonly at: Rect; readonly props: SelectionChipProps } | null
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

const EMPTY: ViewModel = { badge: null, card: null, chip: null, selection: null }

function AccessFrame(props: { readonly src: string; readonly onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  useLayoutEffect(() => {
    // The frame posts its height and when it is done; any other window or origin is ignored.
    const onMessage = (e: MessageEvent) => {
      const own = frame.current ? messageFromFrame(e, [frame.current]) : null
      const m = own?.message
      if (m?.offgridFrame === 'size' && own) {
        own.frame.style.height = `${m.height}px`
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

/** `anchor`: the flagged word's centre, so a floating card grows out of the word. */
export function CardBody({
  body,
  anchor
}: {
  readonly body: CardModel
  readonly anchor?: ScribeAnchor
}) {
  switch (body.kind) {
    case 'issue':
      return <IssueCard {...body.props} {...(anchor ? { anchor } : {})} />
    case 'rewrite':
      return <RewritePicker {...body.props} {...(anchor ? { anchor } : {})} />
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
      const view = { width: innerWidth, height: innerHeight }
      const r = cardRect(props.at, size, { view, prefer: inline ? 'below' : 'above' })
      node.style.left = `${Math.round(r.left)}px`
      node.style.top = `${Math.round(r.top)}px`
    }
    place()
    const grow = new ResizeObserver(place)
    grow.observe(node)
    return () => grow.disconnect()
  }, [props.at, width, inline])
  return (
    <div ref={box} className="card" style={{ width }}>
      <CardBody body={props.body} anchor={centreOf(props.at)} />
    </div>
  )
}

function Overlay(props: { readonly store: Store }) {
  const model = useSyncExternalStore(props.store.subscribe, props.store.get)
  const { badge, card, chip, selection } = model
  return (
    <ScribeRoot injectStyles={false} copy={scribeWords()}>
      {badge && (
        <div className="badge" style={anchorRight(badge.at, innerWidth)}>
          <FieldBadge {...badge.props} />
        </div>
      )}
      {chip && (
        <div className="chip" style={anchorRight(chip.at, innerWidth)}>
          <ImproveChip {...chip.props} />
        </div>
      )}
      <ScribePresence>
        {selection && (
          <div
            key="selection"
            className="selchip"
            style={{ left: selection.at.left, top: selection.at.top }}
          >
            <SelectionChip {...selection.props} />
          </div>
        )}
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
  sheet.replaceSync(SCRIBE_CSS + CSS)
  root.adoptedStyleSheets = [sheet]
  const layer = document.createElement('div')
  layer.className = 'layer'
  // Inside an .ogs root, so the underlines read the ui-library's own tokens and theme.
  const lines = document.createElement('div')
  lines.className = 'ogs'
  lines.dataset.theme = 'system'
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

  // The ui-library's underlines; the issue its card or word lights is marked on the page too.
  const underlines = createUnderlines(lines)
  scribeConductor.subscribe((id) => underlines.light(id))

  const store = createStore()
  createRoot(ui).render(<Overlay store={store} />)

  return {
    mirrorHost: () => measure,
    underline: (next) => underlines.draw(next),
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
