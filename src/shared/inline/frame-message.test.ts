import { describe, expect, it } from 'vitest'
import { MAX_FRAME_HEIGHT, parseFrameMessage } from './frame-message'

describe('parseFrameMessage', () => {
  it('reads the height, clamped, and close with or without giving focus back', () => {
    expect(parseFrameMessage({ offgridFrame: 'close' })).toEqual({
      offgridFrame: 'close',
      refocus: false
    })
    expect(parseFrameMessage({ offgridFrame: 'close', refocus: true })).toEqual({
      offgridFrame: 'close',
      refocus: true
    })
    expect(parseFrameMessage({ offgridFrame: 'size', height: 180.2 })).toEqual({
      offgridFrame: 'size',
      height: 181
    })
    expect(parseFrameMessage({ offgridFrame: 'size', height: 1e6 })).toEqual({
      offgridFrame: 'size',
      height: MAX_FRAME_HEIGHT
    })
    expect(parseFrameMessage({ offgridFrame: 'size', height: -5 })).toEqual({
      offgridFrame: 'size',
      height: 0
    })
  })

  it('ignores anything else a page might post', () => {
    for (const data of [
      null,
      'close',
      {},
      { offgridFrame: 'size' },
      { offgridFrame: 'size', height: Number.NaN },
      { offgridFrame: 'size', height: '100' },
      { offgridFrame: 'fill' },
      { offgridOffer: 'close' }
    ]) {
      expect(parseFrameMessage(data)).toBeNull()
    }
  })
})
