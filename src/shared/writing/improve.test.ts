import { describe, expect, it } from 'vitest'
import type { ModelsInventoryResponse } from '../bridge/media-protocol'
import { improveChipState, modelToLoad } from './improve'

const entry = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id.toUpperCase(),
  kind: 'text',
  tags: [],
  sizeBytes: 1,
  comingSoon: false,
  remote: false,
  vision: false,
  files: [],
  ...over
})

const inventory = (over: Partial<ModelsInventoryResponse>): ModelsInventoryResponse => ({
  catalog: [
    entry('cloud', { remote: true }),
    entry('small'),
    entry('big'),
    entry('img', { kind: 'image' })
  ] as never,
  installed: ['cloud', 'small', 'big', 'img'],
  active: { text: null, image: null, computer_use: null, voice: null, transcription: null },
  activeIds: [],
  taskRoles: { tasks: [], badges: {} },
  ...over
})

describe('modelToLoad', () => {
  it('picks an installed local chat model, the active one first', () => {
    expect(modelToLoad(inventory({}))).toEqual({ id: 'small', name: 'SMALL' })
    expect(modelToLoad(inventory({ active: { ...inventory({}).active, text: 'big' } }))).toEqual({
      id: 'big',
      name: 'BIG'
    })
  })

  it('is null with no installed chat model, or no inventory', () => {
    expect(modelToLoad(inventory({ installed: ['img', 'cloud'] }))).toBeNull()
    expect(modelToLoad(null)).toBeNull()
  })
})

describe('improveChipState', () => {
  it('works while the version is written, then rests', () => {
    expect(improveChipState('working', null)).toEqual({ kind: 'working' })
    expect(improveChipState({ ok: true, options: ['x'] }, null)).toEqual({ kind: 'idle' })
    expect(improveChipState(null, null)).toEqual({ kind: 'idle' })
    expect(improveChipState({ ok: false, reason: 'failed' }, null)).toEqual({ kind: 'idle' })
  })

  it('says a model is needed, naming the one Load model will load', () => {
    expect(
      improveChipState({ ok: false, reason: 'no_model' }, { id: 'small', name: 'Qwen 3 4B' })
    ).toEqual({ kind: 'no-model', model: 'Qwen 3 4B' })
    expect(improveChipState({ ok: false, reason: 'no_model' }, null)).toEqual({
      kind: 'no-model',
      model: 'a model'
    })
  })
})

describe('warming up', () => {
  it('shows Warming up while the model loads, so the press waits instead of failing', () => {
    expect(improveChipState('warming', null)).toEqual({ kind: 'warming' })
  })
})

describe('warmingOf', () => {
  it("reads the desktop's status, in its current and earlier shapes", async () => {
    const { warmingOf } = await import('./improve')
    expect(warmingOf({ rewriteModel: { loaded: false, warming: true } })).toBe(true)
    expect(warmingOf({ warming: true })).toBe(true)
    expect(warmingOf({ rewriteModel: { loaded: true } })).toBe(false)
    expect(warmingOf(null)).toBe(false)
  })
})
