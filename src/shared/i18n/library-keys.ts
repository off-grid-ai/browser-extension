// The words the ui library's Scribe components draw on a page. Their JSX goes through the i18n runtime
// (vite.siblings.ts, libraryTextInAppLanguage), which shows any text the catalog has; this list puts
// them in the catalog, since the collect pass reads only this repo's source. Counts become placeholders
// ("Version 1 of 3" is "Version {0} of {1}"). Keep it in step with @offgrid/operator-ui/scribe.

import { msg } from '@offgrid/i18n'

export const LIBRARY_KEYS: readonly string[] = [
  // The badge
  msg('Checking'),
  msg('No issues'),
  msg('1 writing issue'),
  msg('2 writing issues'),
  msg('Scribe is off here'),
  msg('Turn on'),
  msg('Allow'),
  msg("Off Grid AI isn't running"),
  msg('Grammar checks after download'),
  msg('Rewrites need a model'),
  msg("Can't check text here"),
  msg('Rewrite selection'),
  msg('Sounds neutral'),
  msg('Sounds friendly'),
  msg('Sounds confident'),
  msg('Sounds formal'),
  msg('Sounds casual'),
  msg('Sounds harsh'),
  msg('Sounds harsh: soften'),
  // The issue card
  msg('Previous issue'),
  msg('Next issue'),
  msg("Wrong: don't flag this again"),
  msg('Not now'),
  msg('Close'),
  // The paragraph chip and the rewrite picker
  msg('Improve paragraph'),
  msg('Improving paragraph'),
  msg('Warming up…'),
  msg('Action'),
  msg('Rewrite style'),
  msg('Tell it what you need'),
  msg('Write it this way'),
  msg('Writing'),
  msg('Writing a version'),
  msg('Writing a version…'),
  msg('Previous version'),
  msg('Next version'),
  msg('Version 1 of 2'),
  msg('Show changes'),
  msg('Structure'),
  // The writing review
  msg('Writing review'),
  msg('Review'),
  msg('Reviewing'),
  msg('Review again'),
  msg('Looks good'),
  msg('Categories'),
  msg('Correctness'),
  msg('So what?'),
  msg('Wall of text')
]
