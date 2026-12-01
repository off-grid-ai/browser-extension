// Scribe's words. The ones every surface shares (failures, what "Wrong" taught, Rewrite) are
// @offgrid/writing's; only the page's own lines live here (the badge, the all-sites ask, the
// site switch). Brand voice: short, plain, no exclamation marks, no em dashes.

import { t, translate } from '@offgrid/i18n'
import { ERROR_COPY, learnedLine, SCRIBE_COPY as SHARED_COPY, type Learned } from '@offgrid/writing'
import type { ScribeAway, WritingFailure } from './contracts'

export const SCRIBE_COPY = {
  badge: (count: number) =>
    count === 0
      ? t('No writing issues')
      : count === 1
        ? t('1 writing issue')
        : t('{0} writing issues', count),
  get away() {
    return t('Open Off Grid AI to check writing')
  },
  get openApp() {
    return t('Open Off Grid AI')
  },
  get allSites() {
    return t('Check writing on every site')
  },
  get allSitesWhy() {
    return t('Text is checked by Off Grid AI on this computer. Nothing goes anywhere else.')
  },
  get notHere() {
    return t('Not on this site')
  },
  get offHere() {
    return t('Off on this site. Turn it back on in Settings.')
  },
  get rewrite() {
    return translate(SHARED_COPY.rewrite)
  },
  /** The empty Writing box: what goes in it, so an empty screen still says what to do. */
  get pasteHere() {
    return t('Paste or type text to check or rewrite')
  },
  get tryAgain() {
    return t('Try again')
  },
  get canvas() {
    return t("Can't check text here. Select text and right-click to rewrite it.")
  }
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
export const learnedWord = (word: string): string => t('Won\'t flag "{0}" again', word)

export { learnedLine, type Learned }

/** The badge's line while the desktop part is away: open the app, pair it, or get Pro. */
export const awayLine = (reason: ScribeAway): string =>
  reason === 'offline' ? SCRIBE_COPY.away : translate(FAILURE_COPY[reason])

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

export const FAILURE_STEP_LABEL: Readonly<Record<FailureStep, string>> = {
  get models() {
    return t('Choose model')
  },
  get pair() {
    return t('Pair with desktop')
  },
  get 'open-desktop'() {
    return SCRIBE_COPY.openApp
  },
  get retry() {
    return SCRIBE_COPY.tryAgain
  }
}
