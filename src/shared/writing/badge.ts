// The field badge's state in the ui-library's terms, and the tone glyph. Pure.

import type { FieldBadgeState, ScribeTone } from '@offgrid/operator-ui/scribe'
import type { ScribeState } from './contracts'

const TONES: readonly string[] = ['neutral', 'friendly', 'confident', 'formal', 'casual', 'harsh']

/** The ui-library's six tones; the engine's "hesitant" reads as neutral on the glyph. */
export function glyphTone(label: string | undefined): ScribeTone | undefined {
  if (!label) {
    return undefined
  }
  return TONES.includes(label) ? (label as ScribeTone) : 'neutral'
}

export interface BadgeInput {
  readonly state: ScribeState | null
  readonly count: number
  /** The grammar model is downloading: rules still run. */
  readonly modelLoading: boolean
  readonly site: string
}

/** The badge for the field now; null draws none. */
export function badgeStateFor(input: BadgeInput): FieldBadgeState | null {
  const s = input.state
  // Writing help is Pro: without it, no badge at all (the teaser is held in the plan).
  if (!s || (s.state === 'away' && s.reason === 'pro_required')) {
    return null
  }
  if (s.state === 'off') {
    return { kind: 'off', site: input.site }
  }
  if (s.state === 'away') {
    return { kind: 'desktop-offline' }
  }
  return input.modelLoading ? { kind: 'model-loading' } : { kind: 'ready', count: input.count }
}
