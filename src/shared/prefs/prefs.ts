// Extension-local preferences. Only things the desktop has no setting for live here (how
// the PANEL behaves); model settings are the desktop's and are read and written over the
// gateway, never copied.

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
  /** Kokoro voice id for read-aloud. Undefined = the desktop's default. */
  readonly voice?: string
  /** Speak each answer when it finishes. */
  readonly autoRead: boolean
  /** Playback speed for read-aloud. */
  readonly speechRate: number
  /** Send on Enter (Shift+Enter for a newline) vs. Ctrl/Cmd+Enter. */
  readonly enterToSend: boolean
  /** Use the built-in demo desktop when Off Grid AI Desktop is not reachable. */
  readonly desktopDemo: boolean
  readonly theme: ThemeMode
  /** Under each answer, a Generation details line (model, speed, tokens). Off, as on the desktop. */
  readonly showGenerationDetails: boolean
}

export const DEFAULT_PREFS: Prefs = {
  autoRead: false,
  speechRate: 1,
  enterToSend: true,
  desktopDemo: false,
  theme: 'system',
  showGenerationDetails: false
}

export const SPEECH_RATES = [0.75, 1, 1.25, 1.5] as const

/** Validate stored prefs field by field; anything malformed falls back to its default. */
export function parsePrefs(raw: unknown): Prefs {
  if (typeof raw !== 'object' || raw === null) {
    return DEFAULT_PREFS
  }
  const r = raw as Record<string, unknown>
  const voice = typeof r.voice === 'string' && r.voice ? r.voice : undefined
  const desktopAddress = desktopEndpoint(r.desktopAddress)
  return {
    autoRead: typeof r.autoRead === 'boolean' ? r.autoRead : DEFAULT_PREFS.autoRead,
    speechRate: (SPEECH_RATES as readonly unknown[]).includes(r.speechRate)
      ? (r.speechRate as number)
      : DEFAULT_PREFS.speechRate,
    enterToSend: typeof r.enterToSend === 'boolean' ? r.enterToSend : DEFAULT_PREFS.enterToSend,
    desktopDemo: r.desktopDemo === true,
    showGenerationDetails: r.showGenerationDetails === true,
    theme: (THEME_MODES as readonly unknown[]).includes(r.theme)
      ? (r.theme as ThemeMode)
      : DEFAULT_PREFS.theme,
    ...(voice ? { voice } : {}),
    ...(desktopAddress ? { desktopAddress } : {})
  }
}

/** Apply a change, dropping `voice` when it is cleared rather than storing an empty one. */
export function updatePrefs(prefs: Prefs, change: Partial<Prefs>): Prefs {
  return parsePrefs({ ...prefs, ...change })
}
