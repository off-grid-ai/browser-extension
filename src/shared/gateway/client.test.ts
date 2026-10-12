import { describe, expect, it } from 'vitest'
import { advertisesVision, isChatCapable, mayAcceptImages, modelLabel } from './client'

describe('advertisesVision', () => {
  const model = (kind: string) => ({ id: 'm', ownedBy: 'local', kind }) as never

  it('is true only when the gateway says vision', () => {
    expect(advertisesVision(model('vision'))).toBe(true)
  })

  it.each(['chat', 'image', 'speech', 'transcription', 'unknown'])('is false for %s', (kind) => {
    expect(advertisesVision(model(kind))).toBe(false)
  })

  it('is false for no model at all', () => {
    expect(advertisesVision(undefined)).toBe(false)
  })

  it('does NOT treat an image-generation model as vision', () => {
    // The naming trap: kind 'image' means text-to-image OUTPUT, not vision INPUT.
    expect(advertisesVision(model('image'))).toBe(false)
  })
})

describe('mayAcceptImages', () => {
  it('requires Desktop availability', () => {
    expect(mayAcceptImages({ vision: true })).toBe(true)
    expect(mayAcceptImages({ vision: false })).toBe(false)
    expect(mayAcceptImages(undefined)).toBe(false)
  })
})

describe('modelLabel', () => {
  it('strips a full weights path down to the filename', () => {
    // llama-server reports the id as an absolute path, which is unreadable in a 400px picker.
    expect(
      modelLabel(
        '/Users/apple/Library/Application Support/Off Grid AI Desktop/models/gemma-4-E4B-it-Q4_K_M.gguf'
      )
    ).toBe('gemma-4-E4B-it-Q4_K_M')
  })

  it('strips a Windows path', () => {
    expect(modelLabel('C:\\Users\\me\\models\\qwen3-4B-Q4.gguf')).toBe('qwen3-4B-Q4')
  })

  it('leaves a catalog id alone, since that is the name users recognize', () => {
    expect(modelLabel('unsloth/gemma-4-E4B-it-GGUF')).toBe('unsloth/gemma-4-E4B-it-GGUF')
  })

  it('drops a bare .gguf suffix', () => {
    expect(modelLabel('kokoro.gguf')).toBe('kokoro')
  })

  it('leaves a plain id alone', () => {
    expect(modelLabel('kokoro')).toBe('kokoro')
  })

  it('handles an empty id without throwing', () => {
    expect(modelLabel('')).toBe('')
  })
})

describe('isChatCapable', () => {
  it('uses Desktop active identity without kind guesses', () => {
    const model = { id: 'm', ownedBy: 'local', kind: 'unknown' as const }
    expect(isChatCapable(model, 'm')).toBe(true)
    expect(isChatCapable(model, 'other')).toBe(false)
    expect(isChatCapable(model)).toBe(false)
  })
})
