// The Off Grid AI mark (the chip), for the in-field button and the agent's tab icon. One source:
// the ui-library's OFFGRID_MARK, which the Scribe card's BrandMark draws too. Its module is data
// only (no React), so the vault content script stays small. Drawn inline, so no extension file is
// exposed to pages.

import { OFFGRID_MARK } from '@offgrid/operator-ui/scribe/mark'

/** viewBox and transform of the traced artwork. */
export const LOGO_VIEWBOX = OFFGRID_MARK.viewBox
export const LOGO_TRANSFORM = OFFGRID_MARK.transform
export const LOGO_PATH = OFFGRID_MARK.path

/**
 * The tab icon while Off Grid AI drives a tab: the chip in the banner's emerald on near-black,
 * as a data URI, so the tab strip shows it without exposing an extension file to the page.
 */
export const LOGO_TAB_ICON = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO_VIEWBOX}"><rect width="2048" height="2048" rx="420" fill="#0a0a0a"/><g transform="translate(205,205) scale(0.8)"><g transform="${LOGO_TRANSFORM}"><path fill="#34d399" d="${LOGO_PATH}"/></g></g></svg>`
)}`
