import { describe, it, expect } from 'vitest'
import { createDesktopMedia } from '../../../e2e/fixtures/desktop-media'
import { createManagementState } from '../../../e2e/fixtures/management'
import {
  validateInventory,
  validateActivated,
  validateVoices,
  validateTranscription,
  validateSpeech
} from './media-validation'
import {
  MAX_SPEAK_TEXT_CHARS,
  MAX_TRANSCRIBE_AUDIO_BYTES,
  MAX_MODEL_ID_CHARS,
  MAX_VOICE_ID_CHARS
} from './limits'

describe('e2e Desktop sealed media shapes', () => {
  it('serves responses accepted by every shared validator and changes active identity', async () => {
    const state = createManagementState()
    const stub = createDesktopMedia(state)
    const before = validateInventory(await stub('models.inventory', {}))
    expect(before.active.voice).toBe('kokoro')
    expect(before.catalog.some((m) => m.remote && m.vision)).toBe(true)
    expect(
      validateActivated(await stub('models.activate', { id: 'stub-image', kind: 'image' }))
    ).toBe(true)
    const after = validateInventory(await stub('models.inventory', {}))
    expect(after.active.image).toBe('i.gguf')
    expect(after.activeIds).toContain('stub-image')
    expect(validateVoices(await stub('audio.voices', {}))).toContain('af_heart')
    expect(
      validateTranscription(
        await stub('audio.transcribe', { audio: 'AA==', mimeType: 'audio/webm' })
      )
    ).toBe('what is on this page')
    expect(validateSpeech(await stub('audio.speak', { text: 'hello', voice: 'af_heart' }))).toMatch(
      /^data:audio\/wav;base64,/
    )
  })
  it('refuses invalid requests with Desktop caps', async () => {
    const stub = createDesktopMedia()
    await expect(stub('models.activate', { id: 'missing', kind: 'text' })).rejects.toThrow(
      'not installed'
    )
    await expect(
      stub('models.activate', { id: 'x'.repeat(MAX_MODEL_ID_CHARS + 1), kind: 'text' })
    ).rejects.toThrow('Invalid model')
    await expect(
      stub('audio.speak', { text: 'x'.repeat(MAX_SPEAK_TEXT_CHARS + 1) })
    ).rejects.toThrow('This answer is too long to read aloud.')
    await expect(
      stub('audio.speak', { text: 'hi', voice: 'x'.repeat(MAX_VOICE_ID_CHARS + 1) })
    ).rejects.toThrow('Invalid voice')
    await expect(
      stub('audio.transcribe', { audio: 'AB==', mimeType: 'audio/webm' })
    ).rejects.toThrow('base64')
    await expect(
      stub('audio.transcribe', { audio: 'AA==', mimeType: 'image/png' })
    ).rejects.toThrow('format')
    await expect(
      stub('audio.transcribe', {
        audio: Buffer.alloc(MAX_TRANSCRIBE_AUDIO_BYTES + 1).toString('base64'),
        mimeType: 'audio/webm'
      })
    ).rejects.toThrow('That recording is too long to send. Keep it under about two minutes.')
  })
})
