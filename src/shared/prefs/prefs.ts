// Extension-local preferences. Only things the desktop has no setting for live here (how
// the PANEL behaves); model settings are the desktop's and are read and written over the
// gateway, never copied.

import { localeByCode } from '@offgrid/i18n'
import { desktopEndpoint } from '../gateway/endpoint'

export const PREFS_KEY = 'offgrid.prefs.v1'

/** Like Off Grid AI Desktop: follow the system, or pin light or dark. */
export const THEME_MODES = ['system', 'light', 'dark'] as const
export type ThemeMode = (typeof THEME_MODES)[number]

/** The theme to paint: the pinned one, or the system's. */
export function resolveTheme(mode: ThemeMode, systemDark: boolean): 'light' | 'dark' {
  if (mode === 'system') {
    return systemDark ? 'dark' : 'light'
  }
  return mode
}

export interface Prefs {
  /** Private address of this desktop. Absent keeps the local gateway default. */
  readonly desktopAddress?: string
  /** Send on Enter (Shift+Enter for a newline) vs. Ctrl/Cmd+Enter. */
  readonly enterToSend: boolean
  /** Use the built-in demo desktop when Off Grid AI Desktop is not reachable. */
  readonly theme: ThemeMode
  /** Under each answer, a Generation details line (model, speed, tokens). Off, as on the desktop. */
  readonly showGenerationDetails: boolean
  /** The panel's language, a shipped locale code. Absent follows the browser's language. */
  readonly language?: string | undefined
}

export const DEFAULT_PREFS: Prefs = {
  enterToSend: true,
  theme: 'system',
  showGenerationDetails: false
}

/** Validate stored prefs field by field; anything malformed falls back to its default. */
export function parsePrefs(raw: unknown): Prefs {
  if (typeof raw !== 'object' || raw === null) {
    return DEFAULT_PREFS
  }
  const r = raw as Record<string, unknown>
  const desktopAddress = desktopEndpoint(r.desktopAddress)
  const language =
    typeof r.language === 'string' && localeByCode(r.language) ? r.language : undefined
  return {
    enterToSend: typeof r.enterToSend === 'boolean' ? r.enterToSend : DEFAULT_PREFS.enterToSend,
    showGenerationDetails: r.showGenerationDetails === true,
    theme: (THEME_MODES as readonly unknown[]).includes(r.theme)
      ? (r.theme as ThemeMode)
      : DEFAULT_PREFS.theme,
    ...(desktopAddress ? { desktopAddress } : {}),
    ...(language ? { language } : {})
  }
}

/** Apply a change, keeping only extension preferences. */
export function updatePrefs(prefs: Prefs, change: Partial<Prefs>): Prefs {
  return parsePrefs({ ...prefs, ...change })
}
