// Every word the Scribe cards draw on a page and in the side panel, in the extension's language.
// The ui library takes them through <ScribeRoot copy> (its ScribeCopy); built once per language,
// so the cards keep one stable copy until the language changes.

import { activeLocale, t } from '@offgrid/i18n'
import type { ScribeCopy } from '@offgrid/operator-ui/scribe'

function build(): ScribeCopy {
  return {
    brand: t('Off Grid AI Scribe'),
    tones: {
      neutral: t('Sounds neutral'),
      friendly: t('Sounds friendly'),
      confident: t('Sounds confident'),
      formal: t('Sounds formal'),
      casual: t('Sounds casual'),
      harsh: t('Sounds harsh')
    },
    issues: (count) => (count === 1 ? t('1 writing issue') : t('{0} writing issues', count)),
    noIssues: t('No issues'),
    checking: t('Checking'),
    softenHarsh: t('Sounds harsh: soften'),
    offline: t("Off Grid AI isn't running"),
    openApp: t('Open Off Grid AI'),
    modelLoading: t('Grammar checks after download'),
    noModel: t('Rewrites need a model'),
    loadModel: (model) => t('Load {0}', model),
    unsupported: t("Can't check text here"),
    rewriteSelection: t('Rewrite selection'),
    needsPermission: t('Check writing on every site'),
    allow: t('Allow'),
    offHere: t('Scribe is off here'),
    offOn: (site) => t('Scribe is off on {0}', site),
    turnOn: t('Turn on'),
    previousIssue: t('Previous issue'),
    nextIssue: t('Next issue'),
    close: t('Close'),
    accept: (fix) => t('Accept: {0}', fix),
    acceptRemove: t('Accept: remove'),
    remove: t('Remove'),
    undo: t('Undo'),
    ignore: t('Ignore'),
    falseAlarm: t("Wrong: don't flag this again"),
    addToDictionary: t('Add to dictionary'),
    rewrite: t('Rewrite'),
    reviewAll: t('Review all'),
    notOn: (site) => t('Not on {0}', site),
    notOnThisSite: t('Not on this site'),
    notNow: t('Not now'),
    improveParagraph: t('Improve paragraph'),
    improvingParagraph: t('Improving paragraph'),
    warmingUp: t('Warming up…'),
    selectionAction: (action) => t('{0} selection', action),
    action: t('Action'),
    tone: t('Tone'),
    direction: t('Tell it what you need'),
    writeItThisWay: t('Write it this way'),
    replace: t('Replace'),
    showChanges: t('Show changes'),
    anotherVersion: t('Another version'),
    tryAgain: t('Try again'),
    sameTone: t('Same tone'),
    rewriteStyle: t('Rewrite style'),
    writingVersion: t('Writing a version'),
    writingVersionBusy: t('Writing a version…'),
    writing: t('Writing'),
    versionOf: (at, total) => t('Version {0} of {1}', at, total),
    previousVersion: t('Previous version'),
    nextVersion: t('Next version'),
    writingReview: t('Writing review'),
    review: t('Review'),
    suggestions: (count) => (count === 1 ? t('1 suggestion') : t('{0} suggestions', count)),
    reviewing: t('Reviewing…'),
    categoryReviewing: t('Reviewing'),
    reviewAgain: t('Review again'),
    looksGood: t('Looks good'),
    categories: t('Categories'),
    categoryLabels: {
      correctness: t('Correctness'),
      clarity: t('Clarity'),
      style: t('Style'),
      tone: t('Tone')
    },
    nothingIn: (category) => t('Nothing in {0}', category),
    rewriteDraft: t('Rewrite draft'),
    soWhat: t('So what?'),
    use: (rewrite) => t('Use: {0}', rewrite),
    wallOfText: t('Wall of text'),
    makeList: t('Make a list'),
    makeListOf: (excerpt) => t('Make a list: {0}', excerpt),
    youWe: (you, we) => t('you {0} · we {1}', you, we),
    youWeSpoken: ({ you, we, target, met }) =>
      met
        ? t('You {0}, we {1}, target {2}:1, met', you, we, target)
        : t('You {0}, we {1}, target {2}:1, not met', you, we, target)
  }
}

let built: { readonly code: string; readonly words: ScribeCopy } | undefined

/** Scribe's words in the active language; the same object until the language changes. */
export function scribeWords(): ScribeCopy {
  const code = activeLocale().code
  if (built?.code !== code) {
    built = { code, words: build() }
  }
  return built.words
}
