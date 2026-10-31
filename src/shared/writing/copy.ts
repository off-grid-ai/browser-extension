// Every word Scribe shows on a page or in the panel, in one place. Brand voice: short, plain,
// no exclamation marks, no em dashes.

import type { Learned } from '@offgrid/writing'
import { PARAGRAPH_MODES } from '@offgrid/operator-ui/scribe'
import type { IssueCategory } from './issue'
import type { RewriteMode, ScribeAway, WritingFailure } from './contracts'

export const SCRIBE_COPY = {
  badge: (count: number) =>
    count === 0 ? 'No writing issues' : `${count} writing ${count === 1 ? 'issue' : 'issues'}`,
  away: 'Open Off Grid to check writing',
  openApp: 'Open Off Grid',
  allSites: 'Check writing on every site',
  allSitesWhy: 'Text is checked by Off Grid on this computer. Nothing goes anywhere else.',
  notHere: 'Not on this site',
  offHere: 'Off on this site. Turn it back on in Settings.',
  wrong: 'Wrong',
  addWord: 'Add to dictionary',
  learned: (word: string) => `Won't flag "${word}" again`,
  mutedRule: "Won't flag this again",
  review: 'Review all',
  fixAll: (count: number) => `Fix ${count}`,
  rewrite: 'Rewrite',
  rewriting: 'Rewriting',
  noFix: 'No one-tap fix',
  canvas: "Can't check text here. Select text and right-click to rewrite it."
} as const

export const CATEGORY_LABEL: Record<IssueCategory, string> = {
  spelling: 'Spelling',
  grammar: 'Grammar',
  punctuation: 'Punctuation',
  'word-choice': 'Word choice',
  clarity: 'Clarity',
  style: 'Style',
  tone: 'Tone'
}

/**
 * The labels of the ways to rewrite: the ui-library's PARAGRAPH_MODES, so every surface names
 * them alike, and Softer, which only the tone glyph offers.
 */
export const REWRITE_LABEL: Record<RewriteMode, string> = {
  ...(Object.fromEntries(PARAGRAPH_MODES.map((m) => [m.id, m.label])) as Record<
    RewriteMode,
    string
  >),
  softer: 'Softer'
}

/** The picker's row of ways to rewrite: the ui-library's own list, in its order. */
export const PICKER_MODES = PARAGRAPH_MODES

export const FAILURE_COPY: Record<WritingFailure, string> = {
  offline: "Off Grid isn't running.",
  not_paired: 'Pair this browser with Off Grid first.',
  pro_required: 'Writing help needs Off Grid Pro.',
  no_model: 'Rewrites need a model. Load one in Off Grid.',
  warming: 'Warming up…',
  grammar_downloading: 'Grammar checks start after the download.',
  failed: 'That did not work. Try again.'
}

/** The card's line for what "Wrong" taught; the word itself when the desktop named nothing. */
export const learnedLine = (learned: Learned | null, word: string): string =>
  learned?.kind === 'rule-muted'
    ? SCRIBE_COPY.mutedRule
    : SCRIBE_COPY.learned(learned?.term ?? word)

/** The badge's line while the desktop part is away: open the app, pair it, or get Pro. */
export const awayLine = (reason: ScribeAway): string =>
  reason === 'offline' ? SCRIBE_COPY.away : FAILURE_COPY[reason]
