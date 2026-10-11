import { describe, expect, it } from 'vitest'
import { doneEvent } from './port-metrics'
import { parseDesktopEvent } from './port'

describe('Desktop generation metrics', () => {
  it('accepts exactly the Pro wire fields through the desktop event parser', () => {
    const metrics = {
      model: 'stub-model',
      promptTokens: 12,
      completionTokens: 5,
      tokensPerSecond: 42.5
    }
    expect(parseDesktopEvent({ type: 'done', metrics })).toEqual({ type: 'done', metrics })
    expect(doneEvent({ ...metrics, modelName: 'other', decodeTokensPerSecond: 100 })).toEqual({
      type: 'done',
      metrics
    })
  })

  it.each([undefined, null, [], 'bad', {}, { modelName: 'm', decodeTokensPerSecond: 42.5 }])(
    'omits the metrics key when no Pro fields are valid: %j',
    (raw) => {
      expect(doneEvent(raw)).toEqual({ type: 'done' })
    }
  )

  it('keeps partial metrics and zero counts', () => {
    expect(
      doneEvent({ model: 'm', promptTokens: 0, completionTokens: 0, tokensPerSecond: 0 })
    ).toEqual({
      type: 'done',
      metrics: { model: 'm', promptTokens: 0, completionTokens: 0, tokensPerSecond: 0 }
    })
    expect(doneEvent({ promptTokens: 12 })).toEqual({
      type: 'done',
      metrics: { promptTokens: 12 }
    })
  })

  it.each([-1, NaN, Infinity, '12', null])('drops invalid numeric fields: %j', (value) => {
    expect(
      doneEvent({ promptTokens: value, completionTokens: value, tokensPerSecond: value })
    ).toEqual({ type: 'done' })
  })

  it('bounds the model name and drops fields with the wrong type', () => {
    expect(doneEvent({ model: 'm'.repeat(200) })).toEqual({
      type: 'done',
      metrics: { model: 'm'.repeat(200) }
    })
    expect(doneEvent({ model: 'm'.repeat(201) })).toEqual({ type: 'done' })
    expect(doneEvent({ model: 3, promptTokens: 12 })).toEqual({
      type: 'done',
      metrics: { promptTokens: 12 }
    })
  })
})
