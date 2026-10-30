// What Scribe's controller (./scribe.ts) and its actions (./scribe-actions.ts) share. A shell,
// excluded from coverage.

import browser from 'webextension-polyfill'
import { envelope } from '@shared/messaging/contracts'
import type { ScribeState } from '@shared/writing/contracts'
import type { Rect } from '@shared/writing/geometry'
import type { Issue } from '@shared/writing/issue'
import type { FieldAdapter } from './scribe-fields'
import type { ScribeView } from './scribe-view'

export async function askWorker<T>(payload: unknown): Promise<T | null> {
  try {
    const reply = (await browser.runtime.sendMessage(envelope(payload))) as { payload?: T }
    return reply?.payload ?? null
  } catch {
    return null
  }
}

/** What the controller and its actions share. */
export interface ScribeContext {
  field: FieldAdapter | null
  /** The last field checked, for fixes the side panel sends back after focus moved there. */
  lastField: FieldAdapter | null
  view: ScribeView
  state: ScribeState | null
  issues: Issue[]
  /** Grammar-model issues, with the text each covered when found. */
  grammar: Array<{ issue: Issue; flagged: string }>
  /** Rule + word pairs the person marked Wrong here. */
  ignored: Set<string>
  dictionary: Set<string>
  /** Issue rects as last drawn, for hover and click. */
  drawn: Array<{ issue: Issue; rects: Rect[] }>
  refresh(): void
  draw(): void
}

export const ignoreKey = (issue: Issue, word: string) => `${issue.rule}\u0000${word.toLowerCase()}`
