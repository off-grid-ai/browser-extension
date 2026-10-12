import { modelCards, textModelChoices } from './model-cards'
const NONE = { text: null, image: null, computer_use: null, voice: null, transcription: null }
import { describe, expect, it } from 'vitest'
import { formatBytes } from './models'
describe('model size labels', () => {
  it.each([
    [0, '-'],
    [-1, '-'],
    [1, '1 MB'],
    [640e6, '640 MB'],
    [1.2e9, '1.2 GB']
  ])('formats %s', (bytes, label) => expect(formatBytes(Number(bytes))).toBe(label))
})
describe('Desktop model cards', () => {
  const catalog = [
    {
      id: 'sdxl',
      name: 'SDXL',
      kind: 'image' as const,
      tags: [],
      sizeBytes: 0,
      comingSoon: false,
      remote: false,
      vision: false,
      files: []
    }
  ]
  const input = {
    catalog,
    installed: [],
    active: NONE,
    modelsByTab: {
      text: [
        { id: 'sdxl', label: 'Desktop text choice', active: true },
        { id: 'new', label: 'New model', active: false }
      ],
      voice: [{ id: 'kokoro', label: 'Voice', active: true }]
    }
  }
  it('renders Desktop membership and active flags without local kind, installed or alias rules', () => {
    expect(modelCards(input, 'text').map((card) => [card.id, card.name, card.state])).toEqual([
      ['sdxl', 'Desktop text choice', 'active'],
      ['new', 'New model', 'installed']
    ])
    expect(modelCards(input, 'voice')[0]?.state).toBe('active')
    expect(modelCards(input, 'image')).toEqual([])
    expect(textModelChoices(input).current?.id).toBe('sdxl')
  })
  it('filters only display text', () => {
    expect(modelCards(input, 'text', ' new ').map((card) => card.id)).toEqual(['new'])
    expect(modelCards(input, 'text', 'missing')).toEqual([])
  })
  it('shows only the exact saved id for an older Desktop, disabled', () => {
    expect(
      modelCards({ catalog, installed: [], active: { ...NONE, image: 'weights.gguf' } }, 'image')
    ).toMatchObject([
      {
        id: 'weights.gguf',
        state: 'active',
        disabled: true,
        reason: 'Update Off Grid AI Desktop to change this'
      }
    ])
    expect(modelCards({ catalog, installed: [], active: NONE }, 'text')).toEqual([])
  })
  it('splits remote choices using display metadata', () => {
    const remote = [{ ...catalog[0]!, id: 'r', name: 'Remote', remote: true }]
    expect(
      textModelChoices({
        ...input,
        catalog: remote,
        modelsByTab: { text: [{ id: 'r', label: 'Remote', active: false }] }
      })
    ).toMatchObject({ current: null, onDevice: [], remote: [{ id: 'r' }] })
  })
})
