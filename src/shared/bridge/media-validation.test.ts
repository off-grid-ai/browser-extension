import { describe, it, expect } from 'vitest'
import {
  validateInventory,
  validateVoices,
  validateActivated,
  validateTranscription,
  validateSpeech,
  validateActivation,
  validateSpeakRequest,
  validateTranscribeRequest
} from './media-validation'
import { RPC_METHODS } from './protocol'
import type { ModelsInventoryResponse } from './media-protocol'

const inventory = (): ModelsInventoryResponse => ({
  catalog: [
    {
      id: 'm',
      name: 'Model',
      kind: 'text',
      org: 'Org',
      params: '4B',
      minRamGb: 8,
      tags: ['Fast'],
      sizeBytes: 1,
      comingSoon: false,
      remote: false,
      vision: false,
      files: ['file.gguf'],
      note: 'Note'
    }
  ],
  installed: ['m'],
  active: { text: 'm', image: null, computer_use: null, voice: null, transcription: null },
  activeIds: ['m'],
  taskRoles: {
    tasks: [
      {
        task: 'web_use',
        taskLabel: 'Web Use',
        strategyLabel: 'Decision',
        slots: [
          {
            role: 'decision',
            label: 'Decision model',
            does: 'Decides',
            modelId: 'm',
            modelName: 'Model',
            remote: false
          }
        ]
      }
    ],
    badges: { m: 'Decision model' }
  }
})

describe('strict sealed response validation', () => {
  it('keeps typed catalog metadata and task roles', () => {
    const value = inventory()
    expect(validateInventory(value)).toEqual(value)
    expect(validateVoices({ voices: [] })).toEqual([])
    expect(validateTranscription({ text: '  hello  ' })).toBe('hello')
  })
  it('registers media methods in Desktop order after the task-role method', () => {
    const index = RPC_METHODS.indexOf('models.setTaskRole')
    expect(RPC_METHODS.slice(index + 1, index + 7)).toEqual([
      'models.inventory',
      'models.activate',
      'audio.voices',
      'audio.transcribe',
      'audio.speak',
      'vault'
    ])
  })
  it.each([
    ['catalog', {}],
    ['catalog', [null]],
    ['installed', ['ok', 1]],
    ['installed', {}],
    ['activeIds', null],
    ['activeIds', [1]],
    ['active', []],
    ['active', {}],
    ['taskRoles', null],
    ['taskRoles', { tasks: {}, badges: {} }],
    ['taskRoles', { tasks: [null], badges: {} }],
    ['taskRoles', { tasks: [], badges: [] }],
    ['taskRoles', { tasks: [], badges: { bad: 1 } }]
  ])('rejects invalid inventory %s', (key, value) => {
    expect(() => validateInventory({ ...inventory(), [String(key)]: value })).toThrow(
      'Malformed models.inventory'
    )
  })
  it.each([
    'id',
    'name',
    'kind',
    'org',
    'params',
    'minRamGb',
    'tags',
    'sizeBytes',
    'comingSoon',
    'remote',
    'vision',
    'files',
    'note'
  ])('rejects malformed catalog field %s instead of dropping it', (key) => {
    const value = inventory()
    value.catalog[0] = { ...value.catalog[0]!, [key]: null }
    expect(() => validateInventory(value)).toThrow('Malformed models.inventory')
  })
  it.each([NaN, Infinity, -1])('rejects invalid catalog size %s', (sizeBytes) => {
    const value = inventory()
    value.catalog[0]!.sizeBytes = sizeBytes
    expect(() => validateInventory(value)).toThrow()
  })
  it.each(['task', 'taskLabel', 'strategyLabel', 'slots'])(
    'rejects malformed task field %s',
    (key) => {
      const value = inventory()
      value.taskRoles = {
        ...value.taskRoles,
        tasks: [{ ...value.taskRoles.tasks[0]!, [key]: null }]
      }
      expect(() => validateInventory(value)).toThrow()
    }
  )
  it.each(['role', 'label', 'does', 'modelId', 'modelName', 'remote'])(
    'rejects malformed role field %s',
    (key) => {
      const value = inventory()
      const task = value.taskRoles.tasks[0]!
      value.taskRoles = {
        ...value.taskRoles,
        tasks: [{ ...task, slots: [{ ...task.slots[0]!, [key]: null }] }]
      }
      expect(() => validateInventory(value)).toThrow()
    }
  )
  it('rejects a missing active slot and invalid voice members', () => {
    expect(() =>
      validateInventory({ ...inventory(), active: { ...inventory().active, text: 3 } })
    ).toThrow()
    expect(() => validateVoices({ voices: ['ok', 2] })).toThrow('Malformed audio.voices')
    expect(() => validateActivated({ success: false })).toThrow('Malformed models.activate')
    expect(() => validateSpeech({ audio: 'AA==', mimeType: 'text/html' })).toThrow(
      'Malformed audio.speak'
    )
  })
})

describe('media request formats', () => {
  it.each([
    'audio/webm',
    'audio/ogg',
    'audio/mp4',
    'audio/wav',
    'audio/x-wav',
    'audio/mpeg',
    'audio/webm;codecs=opus'
  ])('accepts supported MIME %s with canonical base64', (mimeType) => {
    for (const audio of ['AA==', 'AAA=', 'AAAA']) {
      expect(validateTranscribeRequest({ audio, mimeType })).toEqual({ audio, mimeType })
    }
  })
  it.each([null, [], {}, { audio: 3, mimeType: 'audio/webm' }, { audio: 'AA==', mimeType: 3 }])(
    'rejects incomplete audio %j',
    (value) => expect(() => validateTranscribeRequest(value)).toThrow()
  )
  it.each([
    null,
    {},
    { id: 3, kind: 'text' },
    { id: '', kind: 'text' },
    { id: ' ', kind: 'text' },
    { id: 'm', kind: 'speech' }
  ])('rejects invalid model request %j', (value) =>
    expect(() => validateActivation(value)).toThrow()
  )
  it.each([
    null,
    {},
    { text: 3 },
    { text: '' },
    { text: ' ' },
    { text: 'hi', voice: 3 },
    { text: 'hi', voice: '' },
    { text: 'hi', voice: ' ' }
  ])('rejects invalid speech request %j', (value) =>
    expect(() => validateSpeakRequest(value)).toThrow()
  )
})
