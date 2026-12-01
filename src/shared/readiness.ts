// Why a chat feature cannot run right now, in one line, and the one next step: the shared rule
// every Off Grid AI app reads (@offgrid/features readiness), over what the desktop tells this
// panel. Here a model is always the desktop's, so the step opens the panel's Models screen on the
// right tab: choose one that is there, or see that one must be downloaded in the desktop. Pure.

import { modelReadiness, type ModelNeed, type Readiness } from '@offgrid/features/access'
import type { CatalogKind } from './capabilities'
import type { Features } from './features'

/** What a panel feature needs from the desktop's models. */
export type PanelNeed = Extract<
  ModelNeed,
  'chat' | 'vision' | 'tools' | 'image' | 'speech' | 'voice'
>

/** The Models tab where each need is met. Vision and tools are chat models. */
const TAB: Record<PanelNeed, CatalogKind> = {
  chat: 'text',
  vision: 'text',
  tools: 'text',
  image: 'image',
  speech: 'transcription',
  voice: 'voice'
}

const MET: Record<PanelNeed, (f: Features) => boolean> = {
  chat: (f) => f.chat,
  vision: (f) => f.vision === 'yes',
  tools: (f) => f.tools === 'yes',
  image: (f) => f.imageGeneration,
  speech: (f) => f.transcription,
  voice: (f) => f.speech
}

export interface PanelReadiness {
  readonly ready: boolean
  /** One line on why it cannot run. Empty when ready. */
  readonly line: string
  /** The step's words, and the Models tab it opens. */
  readonly step?: { readonly label: string; readonly tab: CatalogKind }
}

/**
 * Can this feature run with the desktop's models now. `canChoose`: the desktop has text models
 * to switch to, so a chat need reads "Choose model" rather than "Get a model".
 */
export function panelReadiness(
  need: PanelNeed,
  features: Features,
  canChoose = false
): PanelReadiness {
  const shared: Readiness = modelReadiness({
    need,
    ready: MET[need](features),
    canChoose: canChoose && TAB[need] === 'text'
  })
  if (shared.ready || !shared.action) {
    return { ready: shared.ready, line: shared.line }
  }
  return { ready: false, line: shared.line, step: { label: shared.action.label, tab: TAB[need] } }
}
