import { MODEL_TABS } from '../capabilities'
import {
  MAX_MODEL_ID_CHARS,
  MAX_VOICE_ID_CHARS,
  MAX_SPEAK_TEXT_CHARS,
  MAX_TRANSCRIBE_AUDIO_BYTES
} from './limits'
import type {
  ModelsInventoryResponse,
  ModelsActivateRequest,
  AudioTranscribeRequest,
  AudioSpeakRequest,
  AudioSpeakResponse
} from './media-protocol'

export const RECORDING_TOO_LONG =
  'That recording is too long to send. Keep it under about two minutes.'
export const SPEECH_TOO_LONG = 'This answer is too long to read aloud.'

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const string = (v: unknown): v is string => typeof v === 'string'
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(string)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const optional = (v: unknown, test: (value: unknown) => boolean): boolean =>
  v === undefined || test(v)

function entry(v: unknown): boolean {
  return (
    object(v) &&
    string(v.id) &&
    string(v.name) &&
    ([...MODEL_TABS, 'vision', 'chat', 'other'] as readonly unknown[]).includes(v.kind) &&
    optional(v.org, string) &&
    optional(v.params, string) &&
    optional(v.note, string) &&
    optional(v.minRamGb, finite) &&
    strings(v.tags) &&
    finite(v.sizeBytes) &&
    v.sizeBytes >= 0 &&
    typeof v.comingSoon === 'boolean' &&
    typeof v.remote === 'boolean' &&
    typeof v.vision === 'boolean' &&
    strings(v.files)
  )
}

function slot(v: unknown): boolean {
  return (
    object(v) &&
    ['reasoner', 'decision', 'grounding_specialist'].includes(v.role as string) &&
    string(v.label) &&
    string(v.does) &&
    string(v.modelId) &&
    string(v.modelName) &&
    typeof v.remote === 'boolean'
  )
}

function task(v: unknown): boolean {
  return (
    object(v) &&
    ['computer_use', 'web_use'].includes(v.task as string) &&
    string(v.taskLabel) &&
    string(v.strategyLabel) &&
    Array.isArray(v.slots) &&
    v.slots.every(slot)
  )
}

function activeModels(v: unknown): boolean {
  return object(v) && MODEL_TABS.every((kind) => v[kind] === null || string(v[kind]))
}

export function validateInventory(v: unknown): ModelsInventoryResponse {
  if (!(
    object(v) &&
    Array.isArray(v.catalog) &&
    v.catalog.every(entry) &&
    strings(v.installed) &&
    strings(v.activeIds) &&
    activeModels(v.active) &&
    object(v.taskRoles) &&
    Array.isArray(v.taskRoles.tasks) &&
    v.taskRoles.tasks.every(task) &&
    object(v.taskRoles.badges) &&
    Object.values(v.taskRoles.badges).every(string)
  )) {
    throw new Error('Malformed models.inventory response from Desktop.')
  }
  return v as unknown as ModelsInventoryResponse
}

export function validateActivated(v: unknown): true {
  if (!object(v) || v.success !== true) {
    throw new Error('Malformed models.activate response from Desktop.')
  }
  return true
}

export function validateVoices(v: unknown): string[] {
  if (!object(v) || !strings(v.voices)) {
    throw new Error('Malformed audio.voices response from Desktop.')
  }
  return v.voices
}

export function validateTranscription(v: unknown): string {
  if (!object(v) || !string(v.text)) {
    throw new Error('Malformed audio.transcribe response from Desktop.')
  }
  return v.text.trim()
}

// ffmpeg input formats accepted by Desktop; codec parameters are permitted on recordings.
const AUDIO_MIME = /^audio\/(webm|ogg|mp4|wav|x-wav|mpeg)(;codecs=[\w.,-]+)?$/

export function validateAudio(v: unknown): AudioSpeakResponse {
  if (
    !object(v) ||
    !string(v.mimeType) ||
    !AUDIO_MIME.test(v.mimeType) ||
    !string(v.audio) ||
    !v.audio ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(v.audio) ||
    v.audio.length % 4 !== 0
  ) {
    throw new Error('Invalid audio format or base64.')
  }
  // Re-encoding also rejects non-zero unused padding bits (for example AB==).
  if (btoa(atob(v.audio)) !== v.audio) {
    throw new Error('Invalid audio format or base64.')
  }
  return { audio: v.audio, mimeType: v.mimeType }
}

export function validateSpeech(v: unknown): string {
  try {
    const audio = validateAudio(v)
    return `data:${audio.mimeType};base64,${audio.audio}`
  } catch {
    throw new Error('Malformed audio.speak response from Desktop.')
  }
}

export function validateActivation(v: unknown): ModelsActivateRequest {
  if (
    !object(v) ||
    !string(v.id) ||
    !v.id.trim() ||
    v.id.length > MAX_MODEL_ID_CHARS ||
    !(MODEL_TABS as readonly unknown[]).includes(v.kind)
  ) {
    throw new Error('Invalid model id or kind.')
  }
  return { id: v.id, kind: v.kind as ModelsActivateRequest['kind'] }
}

export function validateTranscribeRequest(v: unknown): AudioTranscribeRequest {
  const audio = validateAudio(v)
  const padding = audio.audio.endsWith('==') ? 2 : audio.audio.endsWith('=') ? 1 : 0
  const bytes = (audio.audio.length / 4) * 3 - padding
  if (bytes > MAX_TRANSCRIBE_AUDIO_BYTES) {
    throw new Error(RECORDING_TOO_LONG)
  }
  return audio
}

export function recordingRequest(dataUrl: string): AudioTranscribeRequest {
  const match = /^data:([^,]+);base64,(.*)$/.exec(dataUrl)
  return validateTranscribeRequest({ mimeType: match?.[1], audio: match?.[2] })
}

export function validateSpeakRequest(v: unknown): AudioSpeakRequest {
  if (!object(v) || !string(v.text) || !v.text.trim()) {
    throw new Error('Invalid speech text.')
  }
  if (v.text.length > MAX_SPEAK_TEXT_CHARS) {
    throw new Error(SPEECH_TOO_LONG)
  }
  if (
    v.voice !== undefined &&
    (!string(v.voice) || !v.voice.trim() || v.voice.length > MAX_VOICE_ID_CHARS)
  ) {
    throw new Error('Invalid voice id.')
  }
  return { text: v.text, ...(v.voice === undefined ? {} : { voice: v.voice as string }) }
}
