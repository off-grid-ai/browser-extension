import type { RpcMethod } from '../bridge/protocol'
import type { DesktopLink } from './link'
import { speakableText } from '../voice/speech'
import {
  recordingRequest,
  validateActivation,
  validateSpeakRequest,
  validateInventory,
  validateActivated,
  validateVoices,
  validateTranscription,
  validateSpeech
} from '../bridge/media-validation'
import type { GatewayResult } from '../gateway/call'
import { desktopErrorCopy } from './desktop-errors'

export type MediaLink = Pick<
  DesktopLink,
  'modelInventory' | 'activateModel' | 'voices' | 'transcribe' | 'speak'
>

/** Validate before sealing and after opening. No HTTP transport is available here. */
export function mediaLink(
  rpc: (method: RpcMethod, params: Record<string, unknown>) => Promise<unknown>
): MediaLink {
  return {
    modelInventory: async () => validateInventory(await rpc('models.inventory', {})),
    activateModel: async (id, kind) =>
      validateActivated(await rpc('models.activate', { ...validateActivation({ id, kind }) })),
    voices: async () => validateVoices(await rpc('audio.voices', {})),
    transcribe: async (audio) =>
      validateTranscription(await rpc('audio.transcribe', { ...recordingRequest(audio) })),
    speak: async (text, voice) => {
      // Check the original answer too: stripping markdown must not bypass the text cap.
      validateSpeakRequest({ text, voice })
      const params = validateSpeakRequest({ text: speakableText(text), voice })
      return validateSpeech(await rpc('audio.speak', { ...params }))
    }
  }
}

/** Preserve the panel's result envelope and Desktop's specific refusal text. */
export async function mediaResult<T>(request: Promise<T>): Promise<GatewayResult<T>> {
  try {
    return { ok: true, value: await request }
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: 'generation-failed',
        retryable: false,
        message: desktopErrorCopy(error)
      }
    }
  }
}
