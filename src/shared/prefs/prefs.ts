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
  /** Settings › Features: each switched off here as a whole: no offers on pages, no panel screen. */
  readonly features: FeatureSwitches
  /** Ask to save a password or card after it is used on a page. Filling and the key icon stay when off. */
  readonly offerToSave: boolean
  /** The language picked in Settings (a shipped locale code). Absent, or '' in a change, follows the browser's. */
  readonly language?: string
}

/** The features this browser can switch off (@offgrid/features featureSwitchesFor('extension')). On
 *  unless stored off. */
export type SwitchableFeature = 'dictation' | 'scribe' | 'vault' | 'assistant'
export type FeatureSwitches = Readonly<Record<SwitchableFeature, boolean>>

/** The rows Settings shows, worded as every Off Grid AI app words them (@offgrid/features). */
export const FEATURE_SWITCHES: readonly {
  readonly id: SwitchableFeature
  readonly name: string
  readonly does: string
}[] = [
  { id: 'dictation', name: 'Dictation', does: 'Speak instead of typing, anywhere you write' },
  { id: 'scribe', name: 'Scribe', does: 'Spelling, grammar and rewrites in text boxes' },
  { id: 'vault', name: 'Vault', does: 'Saves, fills and offers your passwords' },
  { id: 'assistant', name: 'Assistant', does: 'Does the clicking for you, with your approval' }
]

const ALL_ON: FeatureSwitches = { dictation: true, scribe: true, vault: true, assistant: true }

/** Anything but an explicit `false` is on. */
export function parseFeatureSwitches(raw: unknown): FeatureSwitches {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  return {
    dictation: r.dictation !== false,
    scribe: r.scribe !== false,
    vault: r.vault !== false,
    assistant: r.assistant !== false
  }
}

export const DEFAULT_PREFS: Prefs = {
  enterToSend: true,
  theme: 'system',
  showGenerationDetails: false,
  offerToSave: true,
  features: ALL_ON
}

/** Validate stored prefs field by field; anything malformed falls back to its default. */
export function parsePrefs(raw: unknown): Prefs {
  if (typeof raw !== 'object' || raw === null) {
    return DEFAULT_PREFS
  }
  const r = raw as Record<string, unknown>
  const desktopAddress = desktopEndpoint(r.desktopAddress)
  return {
    enterToSend: typeof r.enterToSend === 'boolean' ? r.enterToSend : DEFAULT_PREFS.enterToSend,
    showGenerationDetails: r.showGenerationDetails === true,
    offerToSave: r.offerToSave !== false,
    features: parseFeatureSwitches(r.features),
    theme: (THEME_MODES as readonly unknown[]).includes(r.theme)
      ? (r.theme as ThemeMode)
      : DEFAULT_PREFS.theme,
    ...(desktopAddress ? { desktopAddress } : {}),
    ...(typeof r.language === 'string' && localeByCode(r.language) ? { language: r.language } : {})
  }
}

/** Apply a change, keeping only extension preferences. */
export function updatePrefs(prefs: Prefs, change: Partial<Prefs>): Prefs {
  return parsePrefs({ ...prefs, ...change })
}
