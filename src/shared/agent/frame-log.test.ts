import { describe, expect, it } from 'vitest'
import { createFrameLog, MAX_PENDING_FRAMES } from './frame-log'

const frame = (label: string) => ({ image: 'data:image/jpeg;base64,/9j/2Q==', label })

describe('frame log', () => {
  it('records only a watched tab, and hands its screens over once, in order', () => {
    const log = createFrameLog()
    log.push(1, frame('ignored'))
    log.watch(1)
    log.push(1, frame('a'))
    log.push(1, frame('b'))
    log.push(2, frame('other tab'))
    expect(log.take(1).map((f) => f.label)).toEqual(['a', 'b'])
    expect(log.take(1)).toEqual([])
    expect(log.take(2)).toEqual([])
    expect(log.watching(2)).toBe(false)
  })

  it('keeps the newest when the panel falls behind, and forgets a tab it stops watching', () => {
    const log = createFrameLog()
    log.watch(1)
    for (let i = 0; i < MAX_PENDING_FRAMES + 3; i++) {
      log.push(1, frame(`s${i}`))
    }
    const taken = log.take(1)
    expect(taken).toHaveLength(MAX_PENDING_FRAMES)
    expect(taken[0]?.label).toBe('s3')
    log.push(1, frame('late'))
    log.unwatch(1)
    expect(log.watching(1)).toBe(false)
    expect(log.take(1)).toEqual([])
  })
})
