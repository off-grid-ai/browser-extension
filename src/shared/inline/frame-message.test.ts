import { describe, expect, it } from 'vitest'
import { MAX_FRAME_HEIGHT, messageFromFrame, parseFrameMessage } from './frame-message'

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

describe('messageFromFrame', () => {
  const own = {}
  const other = {}
  const frame = { src: 'chrome-extension://abc/picker.html#t', contentWindow: own }
  const size = { offgridFrame: 'size', height: 100 }

  it('reads a message from our frame, sent from the extension origin it loaded', () => {
    expect(
      messageFromFrame({ source: own, origin: 'chrome-extension://abc', data: size }, [frame])
    ).toEqual({ frame, message: { offgridFrame: 'size', height: 100 } })
    const firefox = { src: 'moz-extension://u-1/offer.html', contentWindow: own }
    expect(
      messageFromFrame({ source: own, origin: 'moz-extension://u-1', data: size }, [firefox])?.frame
    ).toBe(firefox)
  })

  it('picks the frame whose window sent it', () => {
    const second = { src: 'chrome-extension://abc/offer.html', contentWindow: other }
    expect(
      messageFromFrame({ source: other, origin: 'chrome-extension://abc', data: size }, [
        frame,
        second
      ])?.frame
    ).toBe(second)
  })

  it('ignores our frame once it runs another origin, the page, and opaque origins', () => {
    for (const e of [
      { source: own, origin: 'https://evil.example', data: size },
      { source: own, origin: 'chrome-extension://abcd', data: size },
      { source: own, origin: 'null', data: size },
      { source: own, origin: '', data: size },
      { source: other, origin: 'chrome-extension://abc', data: size },
      { source: null, origin: 'chrome-extension://abc', data: size }
    ]) {
      expect(messageFromFrame(e, [frame])).toBeNull()
    }
  })

  it('ignores a malformed message from our own frame', () => {
    expect(
      messageFromFrame({ source: own, origin: 'chrome-extension://abc', data: 'close' }, [frame])
    ).toBeNull()
  })

  it('never matches a frame that has not loaded a page', () => {
    const blank = { src: '', contentWindow: own }
    expect(
      messageFromFrame({ source: own, origin: 'chrome-extension://abc', data: size }, [blank])
    ).toBeNull()
  })
})
