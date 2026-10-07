// Constants that both the request validators (shared/messaging, loaded by the content script)
// and the gateway clients need. Kept here, outside shared/gateway, so validating a message
// never drags gateway code into a page-injected bundle.

/** The model kinds a consumer switches, as Off Grid AI Mobile does (offGridDesktopModels.ts). */
export const MODEL_TABS = ['text', 'image', 'computer_use', 'voice', 'transcription'] as const
export type CatalogKind = (typeof MODEL_TABS)[number]

export const KIND_LABEL: Record<CatalogKind, string> = {
  text: 'Text',
  image: 'Image',
  // As on the desktop's Models screen: the decision models and grounding specialists tasks run.
  computer_use: 'Tasks',
  voice: 'Voice',
  transcription: 'Transcription'
}

/** Recording formats the desktop's ffmpeg decoder accepts. */
export const AUDIO_DATA_URL =
  /^data:audio\/(webm|ogg|mp4|wav)(;codecs=[\w.,-]+)?;base64,([A-Za-z0-9+/]+=*)$/

export function isAudioDataUrl(value: string): boolean {
  return AUDIO_DATA_URL.test(value)
}

export const MAX_SPEECH_CHARS = 4000
