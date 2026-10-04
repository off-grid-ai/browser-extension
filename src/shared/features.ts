// What will work right now, decided from the gateway's own model list.
//
// The desktop's /v1/models lists an `image`, `speech` or `transcription` entry only when that
// modality is actually usable (an active pick, or a resolved default), and tags text models
// with their runtime capabilities. So every control in the panel can be offered only when the
// request behind it can succeed, instead of failing after the user tries it.

import { isChatCapable, type Model } from './gateway/client'

/** 'yes' = advertised. 'maybe' = not advertised but plausible (see mayAcceptImages). */
export type Support = 'yes' | 'maybe' | 'no'

export interface Features {
  /** A model that can take a chat turn. Everything else in the panel depends on this. */
  readonly chat: boolean
  /** Screenshots and image questions. */
  readonly vision: Support
  /** Agent mode: native tool calling, or a JSON fallback the agent loop parses. */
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

const has = (m: Model | undefined, cap: string) => m?.capabilities?.includes(cap) === true

/**
 * Features for the chosen chat model plus whatever else the gateway lists.
 *
 * Vision and tools are 'maybe' rather than 'no' for an untagged chat model: llama-server does
 * not reliably report them (see mayAcceptImages), and the gateway's precise errors explain a
 * real failure. Image, speech and transcription are exact: the entry is there or it is not.
 */
export function featuresFrom(models: readonly Model[], chatModelId?: string): Features {
  const chatModels = models.filter(isChatCapable)
  const chat = chatModels.find((m) => m.id === chatModelId) ?? chatModels[0]
  if (!chat && models.length === 0) {
    return NO_FEATURES
  }
  const speech = models.find((m) => m.kind === 'speech')
  return {
    chat: chat !== undefined,
    vision: !chat ? 'no' : chat.kind === 'vision' || has(chat, 'vision') ? 'yes' : 'maybe',
    tools: !chat ? 'no' : has(chat, 'tools') ? 'yes' : 'maybe',
    imageGeneration: models.some((m) => m.kind === 'image'),
    speech: speech !== undefined,
    voices: speech?.voices ?? [],
    transcription: models.some((m) => m.kind === 'transcription')
  }
}

/** One line for the popup: what is ready on this machine, in plain words. */
export function readySummary(f: Features): string {
  const parts = [
    f.chat && 'chat',
    f.vision === 'yes' && 'screenshots',
    f.tools === 'yes' && 'agent',
    f.imageGeneration && 'images',
    f.speech && 'read aloud',
    f.transcription && 'voice input'
  ].filter((p): p is string => Boolean(p))
  return parts.length
    ? `Ready on this machine: ${parts.join(', ')}.`
    : 'No models are active. Open Models to install one.'
}
