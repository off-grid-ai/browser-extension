// Desktop owns active-model availability. Gateway entries supply media display data.

import type { TextSettings } from './bridge/settings'
import { UPDATE_DESKTOP } from './desktop/settings-options'
import { mayAcceptImages, type Model } from './gateway/client'

/** Explicit Desktop support only. */
export type Support = 'yes' | 'no'

export interface Features {
  readonly reasonIfNot?: string
  /** A model that can take a chat turn. Everything else in the panel depends on this. */
  readonly chat: boolean
  /** Screenshots and image questions. */
  readonly vision: Support
  /** Agent mode availability for Desktop's active model. */
  readonly tools: Support
  /** "Create image". */
  readonly imageGeneration: boolean
  /** Read aloud, with the voices the speech model offers. */
  readonly speech: boolean
  readonly voices: readonly string[]
  /** Voice input. */
  readonly transcription: boolean
}

export const NO_FEATURES: Features = {
  chat: false,
  vision: 'no',
  tools: 'no',
  imageGeneration: false,
  speech: false,
  voices: [],
  transcription: false
}

/** Only Desktop's active-model availability enables vision and Agent. */
export function featuresFrom(models: readonly Model[], text?: TextSettings): Features {
  const speech = models.find((model) => model.kind === 'speech')
  return {
    chat: Boolean(text?.activeModelId),
    vision: mayAcceptImages(text?.availability) ? 'yes' : 'no',
    tools: text?.availability?.agent === true ? 'yes' : 'no',
    reasonIfNot: text?.availability?.reasonIfNot ?? UPDATE_DESKTOP,
    imageGeneration: models.some((model) => model.kind === 'image'),
    speech: speech !== undefined,
    voices: speech?.voices ?? [],
    transcription: models.some((model) => model.kind === 'transcription')
  }
}
