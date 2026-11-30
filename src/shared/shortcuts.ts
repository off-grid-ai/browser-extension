// What the right-click menu offers and what each entry asks the panel to do. Pure, so the
// wording and the prompts are tested; the worker only registers and dispatches.

import type { FeatureSwitches, SwitchableFeature } from './prefs/prefs'

export type MenuContext = 'editable' | 'selection' | 'page'

export interface MenuEntry {
  readonly id: MenuId
  readonly title: string
  readonly contexts: readonly MenuContext[]
  /** The feature the entry belongs to: switched off, the entry is not offered. */
  readonly feature?: SwitchableFeature
}

export type MenuId =
  'fill-login' | 'generate-password' | 'ask-selection' | 'rewrite-selection' | 'summarize-page'

export const MENU: readonly MenuEntry[] = [
  { id: 'fill-login', title: 'Fill login', contexts: ['editable'], feature: 'vault' },
  {
    id: 'generate-password',
    title: 'Generate and fill password',
    contexts: ['editable'],
    feature: 'vault'
  },
  { id: 'ask-selection', title: 'Ask Off Grid AI about "%s"', contexts: ['selection'] },
  // Scribe's way in where text cannot be read live (Google Docs draws on a canvas).
  {
    id: 'rewrite-selection',
    title: 'Rewrite with Off Grid AI',
    contexts: ['selection'],
    feature: 'scribe'
  },
  { id: 'summarize-page', title: 'Summarize this page', contexts: ['page'] }
]

/** The entries to offer: those of a switched-off feature are left out. */
export function menuFor(features: FeatureSwitches): readonly MenuEntry[] {
  return MENU.filter((m) => !m.feature || features[m.feature])
}

/** Whether a menu entry or shortcut may run now: its feature is on, or it has none. */
export function menuAllowed(id: MenuId, features: FeatureSwitches): boolean {
  return menuFor(features).some((m) => m.id === id)
}

/** A chat turn the panel should send when it opens. */
export interface PendingPrompt {
  readonly text: string
  readonly withPage: boolean
  /** When it was queued; a stale one (panel never opened) is ignored. */
  readonly at: number
}

export const PENDING_PROMPT_KEY = 'offgrid.pending-prompt.v1'
export const PENDING_PROMPT_TTL_MS = 60_000

const MAX_SELECTION = 4000

/** The prompt a menu entry queues for the panel, or null for vault entries. */
export function promptFor(
  id: MenuId,
  selection: string | undefined,
  now: number
): PendingPrompt | null {
  if (id === 'ask-selection') {
    const quoted = (selection ?? '').trim().slice(0, MAX_SELECTION)
    return quoted ? { text: `Explain this:\n\n"${quoted}"`, withPage: false, at: now } : null
  }
  if (id === 'summarize-page') {
    return { text: 'Summarize this page in a few short paragraphs.', withPage: true, at: now }
  }
  return null
}

/** Validate a stored pending prompt; anything malformed or stale is null. */
export function readPendingPrompt(raw: unknown, now: number): PendingPrompt | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const p = raw as Record<string, unknown>
  if (
    typeof p.text !== 'string' ||
    !p.text ||
    typeof p.withPage !== 'boolean' ||
    typeof p.at !== 'number'
  ) {
    return null
  }
  return now - p.at <= PENDING_PROMPT_TTL_MS
    ? { text: p.text, withPage: p.withPage, at: p.at }
    : null
}

export function isMenuId(v: unknown): v is MenuId {
  return MENU.some((m) => m.id === v)
}

/** What the fill-login shortcut does with the site's saved logins. */
export type ShortcutFill =
  | { readonly kind: 'fill'; readonly uuid: string }
  | { readonly kind: 'choose' }
  | { readonly kind: 'none' }

/** One login fills at once. With more than one, the user chooses: a guess could sign them in
 * to the wrong account. */
export function shortcutFill(entries: readonly { readonly uuid: string }[]): ShortcutFill {
  if (entries.length > 1) {
    return { kind: 'choose' }
  }
  return entries[0] ? { kind: 'fill', uuid: entries[0].uuid } : { kind: 'none' }
}
