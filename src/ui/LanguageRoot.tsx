import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { activeLocale } from '@offgrid/i18n'
import { onLanguageChanged } from './applyLanguage'

/**
 * Redraws everything under it in a newly picked language. Screens memoize their text, so a redraw alone
 * would keep the old words: the key change remounts them.
 */
export function LanguageRoot({ children }: { children: ReactNode }): React.JSX.Element {
  const [code, setCode] = useState(() => activeLocale().code)
  useEffect(() => onLanguageChanged((locale) => setCode(locale.code)), [])
  return <Fragment key={code}>{children}</Fragment>
}
