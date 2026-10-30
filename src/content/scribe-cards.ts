// What each Scribe card says and offers. Builds card content from the state the controller
// hands it; the words are shared/writing/copy.ts. A shell, excluded from coverage.

import {
  awayLine,
  CATEGORY_LABEL,
  FAILURE_COPY,
  REWRITE_LABEL,
  SCRIBE_COPY
} from '@shared/writing/copy'
import {
  REWRITE_MODES,
  type RewriteMode,
  type ScribeAway,
  type WritingFailure
} from '@shared/writing/contracts'
import type { Issue } from '@shared/writing/issue'
import type { CardButton, CardContent } from './scribe-view'

type Act = (e: MouseEvent) => void

export interface IssueActions {
  fix(replacement: string, e: MouseEvent): void
  wrong: Act
  addWord: Act
  siteOff: Act
}

export function issueCard(issue: Issue, flagged: string, a: IssueActions): CardContent {
  const fixes: CardButton[] = issue.replacements.slice(0, 3).map((r, i) => ({
    // An empty fix removes the span (an extra space); show what is removed instead.
    label: r === '' ? `Remove "${flagged}"` : r,
    primary: i === 0,
    act: (e) => a.fix(r, e)
  }))
  const links: CardButton[] = [{ label: SCRIBE_COPY.wrong, act: a.wrong }]
  if (issue.category === 'spelling') {
    links.push({ label: SCRIBE_COPY.addWord, act: a.addWord })
  }
  links.push({ label: SCRIBE_COPY.notHere, act: a.siteOff })
  return {
    head: CATEGORY_LABEL[issue.category],
    message: fixes.length ? issue.message : `${issue.message} ${SCRIBE_COPY.noFix}.`,
    buttons: fixes,
    links
  }
}

export function learnedCard(word: string, undo: Act): CardContent {
  return {
    head: 'Learned',
    message: SCRIBE_COPY.learned(word),
    buttons: [{ label: 'Undo', act: undo }]
  }
}

export interface SummaryActions {
  fixAll: Act
  rewrite: Act
  review: Act
  siteOff: Act
}

/** The badge's card: fix what has a fix, rewrite, the full review, and the site switch. */
export function summaryCard(
  counts: { issues: number; fixable: number },
  a: SummaryActions,
  accessFrame: string | null
): CardContent {
  const buttons: CardButton[] = []
  if (counts.fixable > 0) {
    buttons.push({ label: SCRIBE_COPY.fixAll(counts.fixable), primary: true, act: a.fixAll })
  }
  buttons.push({ label: SCRIBE_COPY.rewrite, act: a.rewrite })
  return {
    head: 'Off Grid AI',
    message: SCRIBE_COPY.badge(counts.issues),
    buttons,
    links: [
      { label: SCRIBE_COPY.review, act: a.review },
      { label: SCRIBE_COPY.notHere, act: a.siteOff }
    ],
    ...(accessFrame ? { frame: accessFrame } : {})
  }
}

export function modesCard(pick: (mode: RewriteMode, e: MouseEvent) => void): CardContent {
  return {
    head: SCRIBE_COPY.rewrite,
    options: REWRITE_MODES.map((mode) => ({
      label: REWRITE_LABEL[mode],
      act: (e) => pick(mode, e)
    }))
  }
}

export const busyCard = (): CardContent => ({
  head: SCRIBE_COPY.rewrite,
  message: `${SCRIBE_COPY.rewriting}...`
})

export function optionsCard(
  options: readonly string[],
  choose: (text: string, e: MouseEvent) => void
): CardContent {
  return {
    head: SCRIBE_COPY.rewrite,
    options: options.map((text, i) => ({
      label: text,
      primary: i === 0,
      act: (e) => choose(text, e)
    }))
  }
}

export const failedCard = (reason: WritingFailure, open?: Act): CardContent => ({
  head: 'Off Grid AI',
  message: FAILURE_COPY[reason],
  ...(open && (reason === 'offline' || reason === 'not_paired')
    ? { buttons: [{ label: SCRIBE_COPY.openApp, primary: true, act: open }] }
    : {})
})

/** The desktop part is not there: say why in one line, and offer to open Off Grid when that helps. */
export const awayCard = (reason: ScribeAway, open: Act): CardContent => ({
  head: 'Off Grid AI',
  message: awayLine(reason),
  ...(reason === 'pro_required'
    ? {}
    : { buttons: [{ label: SCRIBE_COPY.openApp, primary: true, act: open }] })
})

export const offCard = (): CardContent => ({ head: 'Off Grid AI', message: SCRIBE_COPY.offHere })
