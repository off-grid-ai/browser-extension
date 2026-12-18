import { describe, expect, it } from 'vitest'
import { NO_FEATURES, type Features } from './features'
import { panelReadiness } from './readiness'

const all: Features = {
  chat: true,
  vision: 'yes',
  tools: 'yes',
  imageGeneration: true,
  speech: true,
  voices: ['af_heart'],
  transcription: true
}

describe('panelReadiness', () => {
  it('has nothing to say when the desktop has what the feature needs', () => {
    for (const need of ['chat', 'vision', 'tools', 'image', 'speech', 'voice'] as const) {
      expect(panelReadiness(need, all)).toEqual({ ready: true, line: '' })
    }
  })

  it('says what is missing in the shared words and opens Models on the right tab', () => {
    expect(panelReadiness('chat', NO_FEATURES)).toEqual({
      ready: false,
      line: 'Needs a chat model.',
      step: { label: 'Get a model', tab: 'text' }
    })
    expect(panelReadiness('image', NO_FEATURES).step).toEqual({
      label: 'Get a model',
      tab: 'image'
    })
    expect(panelReadiness('speech', NO_FEATURES)).toMatchObject({
      line: 'Needs a transcription model.',
      step: { tab: 'transcription' }
    })
    expect(panelReadiness('voice', NO_FEATURES).step?.tab).toBe('voice')
  })

  it('offers to choose when the desktop already has chat models to switch to', () => {
    expect(panelReadiness('chat', NO_FEATURES, true).step).toEqual({
      label: 'Choose model',
      tab: 'text'
    })
    const noTools = { ...all, tools: 'no' as const }
    expect(panelReadiness('tools', noTools, true)).toEqual({
      ready: false,
      line: 'Needs a model that can use tools.',
      step: { label: 'Choose model', tab: 'text' }
    })
    expect(panelReadiness('vision', { ...all, vision: 'no' }, true).line).toBe(
      'Needs a model that can see pictures.'
    )
  })

  it('never offers to choose a kind the panel cannot switch from the chat', () => {
    expect(panelReadiness('image', NO_FEATURES, true).step?.label).toBe('Get a model')
  })
})
