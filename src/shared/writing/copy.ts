// Scribe's words. The ones every surface shares (failures, what "Wrong" taught, Rewrite) are
// @offgrid/writing's; only the page's own lines live here (the badge, the all-sites ask, the
// site switch). Brand voice: short, plain, no exclamation marks, no em dashes.

import { ERROR_COPY, learnedLine, SCRIBE_COPY as SHARED_COPY, type Learned } from '@offgrid/writing'
import type { ScribeAway, WritingFailure } from './contracts'

export const SCRIBE_COPY = {
  badge: (count: number) =>
    count === 0 ? 'No writing issues' : `${count} writing ${count === 1 ? 'issue' : 'issues'}`,
  away: 'Open Off Grid AI to check writing',
  openApp: 'Open Off Grid AI',
  allSites: 'Check writing on every site',
  allSitesWhy: 'Text is checked by Off Grid AI on this computer. Nothing goes anywhere else.',
  notHere: 'Not on this site',
  offHere: 'Off on this site. Turn it back on in Settings.',
  rewrite: SHARED_COPY.rewrite,
  /** The empty Writing box: what goes in it, so an empty screen still says what to do. */
  pasteHere: 'Paste or type text to check or rewrite',
  tryAgain: 'Try again',
  canvas: "Can't check text here. Select text and right-click to rewrite it."
} as const

/** Each failure the extension names, in shared's words for its error code. */
export const FAILURE_COPY: Record<WritingFailure, string> = {
  offline: ERROR_COPY['not-running'],
  not_paired: ERROR_COPY.unpaired,
  pro_required: ERROR_COPY['not-pro'],
  no_model: ERROR_COPY['no-model'],
  grammar_downloading: SHARED_COPY.grammarDownloading,
  failed: ERROR_COPY.internal
}

/** The line for a word just taught, before the desktop says what it learned. */
export const learnedWord = (word: string): string => learnedLine({ kind: 'term', term: word })

export { learnedLine, type Learned }

/** The badge's line while the desktop part is away: open the app, pair it, or get Pro. */
export const awayLine = (reason: ScribeAway): string =>
  reason === 'offline' ? SCRIBE_COPY.away : FAILURE_COPY[reason]

/** The one next step after a writing failure, where the person is. */
export type FailureStep = 'models' | 'pair' | 'open-desktop' | 'retry'

const FAILURE_STEP: Record<WritingFailure, FailureStep> = {
  // The panel's own Models screen switches the desktop's model: no trip to the desktop.
  no_model: 'models',
  not_paired: 'pair',
  offline: 'open-desktop',
  pro_required: 'open-desktop',
  grammar_downloading: 'retry',
  failed: 'retry'
}

export const failureStep = (reason: WritingFailure): FailureStep => FAILURE_STEP[reason]

export const FAILURE_STEP_LABEL: Record<FailureStep, string> = {
  models: 'Choose model',
  pair: 'Pair with desktop',
  'open-desktop': SCRIBE_COPY.openApp,
  retry: SCRIBE_COPY.tryAgain
}
