import { describe, expect, it } from 'vitest'
import { featuresFrom } from './features'
import type { Model } from './gateway/client'
import { UPDATE_DESKTOP } from './desktop/settings-options'

describe('Desktop feature availability', () => {
  it('uses the active model and explicit availability even for an unknown gateway id', () => {
    expect(
      featuresFrom([], {
        activeModelId: 'remote-model',
        availability: { vision: true, agent: true }
      })
    ).toMatchObject({ chat: true, vision: 'yes', tools: 'yes' })
  })
  it('does not infer capabilities from kinds, tags or the first model', () => {
    const models: Model[] = [
      { id: 'a', ownedBy: 'local', kind: 'vision', capabilities: ['tools', 'vision'] }
    ]
    expect(featuresFrom(models)).toMatchObject({
      chat: false,
      vision: 'no',
      tools: 'no',
      reasonIfNot: UPDATE_DESKTOP
    })
    expect(
      featuresFrom(models, {
        activeModelId: 'a',
        availability: { vision: false, agent: false, reasonIfNot: 'Select a tool model.' }
      })
    ).toMatchObject({ chat: true, vision: 'no', tools: 'no', reasonIfNot: 'Select a tool model.' })
  })
  it('keeps Desktop media availability and voices', () => {
    const models: Model[] = [
      { id: 'i', ownedBy: 'local', kind: 'image' },
      { id: 's', ownedBy: 'local', kind: 'speech', voices: ['v'] },
      { id: 't', ownedBy: 'local', kind: 'transcription' }
    ]
    expect(featuresFrom(models)).toMatchObject({
      imageGeneration: true,
      speech: true,
      voices: ['v'],
      transcription: true
    })
    expect(featuresFrom([])).toMatchObject({
      imageGeneration: false,
      speech: false,
      voices: [],
      transcription: false
    })
  })
})
