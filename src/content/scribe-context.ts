// What Scribe's controller (./scribe.ts) and its actions (./scribe-actions.ts) share. A shell,
// excluded from coverage.

import browser from 'webextension-polyfill'
import type { ToneReading } from '@offgrid/writing'
import { envelope } from '@shared/messaging/contracts'
import type { ScribeState } from '@shared/writing/contracts'
import type { Rect } from '@shared/writing/geometry'
import type { Issue } from '@shared/writing/issue'
import type { FieldAdapter } from './scribe-fields'
import type { CardModel, ScribeView } from './scribe-view'
import type { FixHistory } from './scribe-undo'
import type { ImproveChipState } from '@offgrid/operator-ui/scribe'
import type { RewriteSpan as Paragraph } from '@offgrid/writing'

export async function askWorker<T>(payload: unknown): Promise<T | null> {
  try {
    const reply = (await browser.runtime.sendMessage(envelope(payload))) as { payload?: T }
    return reply?.payload ?? null
  } catch {
    return null
  }
}

export type Anchor = () => Rect | null

/** The helpers every Scribe action uses: the text, where to anchor, open and close a card. */
export interface ScribeKit {
  text(): string
  readonly site: string
  badgeAt: Anchor
  close(): void
  show(card: OpenCard): void
  openDesktop(): void
}

/** The open card: rebuilt on every paint, so it follows its word as the page scrolls. */
export interface OpenCard {
  readonly key: string
  /** Runs as the card closes: a streamed rewrite stops. */
  onClose?(): void
  anchor(): Rect | null
  body(): CardModel
}

/** What the controller and its actions share. */
export interface ScribeContext {
  field: FieldAdapter | null
  /** The last field checked, for fixes the side panel sends back after focus moved there. */
  lastField: FieldAdapter | null
  readonly view: ScribeView
  /** Scribe's own fixes, so Cmd+Z reverts one even in an editor with its own history. */
  readonly history: FixHistory
  state: ScribeState | null
  issues: Issue[]
  /** Grammar-model issues, with the text each covered when found. */
  grammar: Array<{ issue: Issue; flagged: string }>
  /** Rule + word pairs the person marked Wrong here, and single issues they ignored. */
  ignored: Set<string>
  /** Issue rects as last drawn, for hover and click. */
  drawn: Array<{ issue: Issue; rects: Rect[] }>
  /** The issue under the pointer, for the underline's hover mark. */
  hoverId: string | null
  tone: ToneReading | null
  /** The grammar model is downloading: rules still run. */
  modelLoading: boolean
  card: OpenCard | null
  /** A selection worth a rewrite, for the selection chip; null while none or dismissed. */
  selection: { readonly start: number; readonly end: number } | null
  /** The Improve chip on the paragraph under the caret, and its state. */
  chip: { paragraph: Paragraph; state: ImproveChipState; expanded: boolean } | null
  refresh(): void
  draw(): void
}

export const ignoreKey = (issue: Issue, word: string) => `${issue.rule}\u0000${word.toLowerCase()}`
export const ignoreOnce = (issue: Issue, word: string) =>
  `${issue.start}\u0000${word.toLowerCase()}`
