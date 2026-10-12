// Browser-safe limits from Desktop's extension bridge. Keep these in sync.
export const MAX_SEALED_REQUEST_BYTES = 4 * 1024 * 1024
export const MAX_SEALED_RESPONSE_BYTES = MAX_SEALED_REQUEST_BYTES
export const SEALED_METADATA_BYTES = 1024
export const MAX_RPC_PLAINTEXT_BYTES =
  Math.floor((MAX_SEALED_REQUEST_BYTES - SEALED_METADATA_BYTES) / 4) * 3 - 16
export const MAX_TRANSCRIBE_AUDIO_BYTES =
  Math.floor((MAX_RPC_PLAINTEXT_BYTES - SEALED_METADATA_BYTES) / 4) * 3
export const MAX_SPEAK_TEXT_CHARS = 8000
export const MAX_MODEL_ID_CHARS = 400
export const MAX_VOICE_ID_CHARS = 64
