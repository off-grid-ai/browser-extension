import { describe, expect, it } from 'vitest'
import { base64Bytes, MAX_IMAGE_BYTES, MAX_IMAGE_EDGE, parseDataUrl, planResize } from './encode'

describe('base64Bytes', () => {
  it.each([
    ['no padding', 'AAAA', 3],
    ['one pad', 'AAA=', 2],
    ['two pads', 'AA==', 1],
    ['eight chars', 'AAAAAAAA', 6]
  ])('computes %s', (_label, input, expected) => {
    expect(base64Bytes(input)).toBe(expected)
  })

  it('matches an actual decode', () => {
    // Guards the arithmetic against a real encoder rather than trusting the formula.
    const raw = 'the quick brown fox jumps'
    const encoded = Buffer.from(raw).toString('base64')
    expect(base64Bytes(encoded)).toBe(Buffer.byteLength(raw))
  })
})

describe('parseDataUrl', () => {
  it('parses a png', () => {
    const parsed = parseDataUrl('data:image/png;base64,AAAA')
    expect(parsed).toMatchObject({ format: 'png', base64: 'AAAA', bytes: 3 })
  })

  it('parses a jpeg', () => {
    expect(parseDataUrl('data:image/jpeg;base64,AAAA')?.format).toBe('jpeg')
  })

  // svg+xml is the important rejection: it is an image MIME that can carry script, and it
  // would sail through a `startsWith('data:image')` check.
  it.each([
    ['svg+xml', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='],
    ['gif', 'data:image/gif;base64,R0lGODlh'],
    ['webp', 'data:image/webp;base64,UklGRg=='],
    ['text/html', 'data:text/html;base64,PGh0bWw+'],
    ['a remote url', 'https://example.com/a.png'],
    ['a non-base64 data url', 'data:image/png,rawbytes'],
    ['illegal base64 characters', 'data:image/png;base64,has spaces!'],
    ['an empty payload', 'data:image/png;base64,'],
    ['an empty string', '']
  ])('rejects %s', (_label, value) => {
    expect(parseDataUrl(value)).toBeNull()
  })
})

describe('planResize', () => {
  const small = { width: 1280, height: 720, bytes: 400_000 }

  it('does nothing when the image is within both limits', () => {
    const plan = planResize(small)
    expect(plan.needsResize).toBe(false)
    expect(plan.scale).toBe(1)
  })

  it('scales down an oversized image to the max edge', () => {
    const plan = planResize({ width: 3840, height: 2160, bytes: 100_000 })
    expect(plan.needsResize).toBe(true)
    expect(plan.scale).toBeCloseTo(MAX_IMAGE_EDGE / 3840, 5)
  })

  it('uses height when the page is taller than it is wide', () => {
    const plan = planResize({ width: 800, height: 4000, bytes: 100_000 })
    expect(plan.scale).toBeCloseTo(MAX_IMAGE_EDGE / 4000, 5)
  })

  it('re-encodes an image that is small in pixels but over budget', () => {
    // A dense page PNG compresses badly: within the edge limit yet far over the byte
    // budget. Checking only dimensions would let this through and stall the request.
    const plan = planResize({ width: 1200, height: 800, bytes: 6_000_000 })
    expect(plan.needsResize).toBe(true)
    expect(plan.scale).toBeLessThan(1)
  })

  it('takes the smaller of the dimension and budget scales', () => {
    const plan = planResize({ width: 3840, height: 2160, bytes: 12_000_000 })
    const dimensionScale = MAX_IMAGE_EDGE / 3840
    expect(plan.scale).toBeLessThanOrEqual(dimensionScale)
  })

  it('never scales below the legibility floor', () => {
    // Past a point a smaller image is worse than a truncated one — unreadable text means
    // the model answers confidently about nothing.
    const plan = planResize({ width: 4000, height: 4000, bytes: 200_000_000 })
    expect(plan.scale).toBe(0.35)
  })

  it('always targets jpeg when re-encoding', () => {
    expect(planResize({ width: 4000, height: 4000, bytes: 9_000_000 }).format).toBe('jpeg')
  })

  it('honours custom limits', () => {
    const plan = planResize({ ...small, maxEdge: 640 })
    expect(plan.needsResize).toBe(true)
    expect(plan.scale).toBeCloseTo(640 / 1280, 5)
  })

  it('does not produce Infinity or NaN for degenerate dimensions', () => {
    // A capture can come back 0x0 if the tab was mid-navigation.
    const plan = planResize({ width: 0, height: 0, bytes: 0 })
    expect(Number.isFinite(plan.scale)).toBe(true)
    expect(plan.scale).toBe(1)
  })

  it('handles zero bytes with oversized dimensions without dividing by zero', () => {
    const plan = planResize({ width: 5000, height: 100, bytes: 0 })
    expect(Number.isFinite(plan.scale)).toBe(true)
    expect(plan.scale).toBeCloseTo(MAX_IMAGE_EDGE / 5000, 5)
  })

  it('treats exactly-at-budget as within budget', () => {
    expect(planResize({ width: 100, height: 100, bytes: MAX_IMAGE_BYTES }).needsResize).toBe(false)
  })
})
