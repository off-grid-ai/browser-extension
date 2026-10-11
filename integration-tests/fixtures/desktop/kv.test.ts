import { describe, expect, it } from 'vitest'
import { createMemoryStore, createSerialQueue } from './kv'

describe('createMemoryStore', () => {
  it('returns undefined for a missing key and copies values in and out', async () => {
    const store = createMemoryStore({ seeded: { n: 1 } })
    expect(await store.get('missing')).toBeUndefined()
    expect(await store.get('seeded')).toEqual({ n: 1 })
    const value = { list: [1] }
    await store.set('k', value)
    value.list.push(2)
    const read = (await store.get('k')) as { list: number[] }
    expect(read).toEqual({ list: [1] })
    read.list.push(3)
    expect(await store.get('k')).toEqual({ list: [1] })
  })
})

describe('createSerialQueue', () => {
  it('runs tasks one at a time in call order', async () => {
    const serial = createSerialQueue()
    const log: string[] = []
    const task = (name: string, ms: number) => () =>
      new Promise<string>((resolve) => {
        log.push(`start ${name}`)
        setTimeout(() => {
          log.push(`end ${name}`)
          resolve(name)
        }, ms)
      })
    const results = await Promise.all([serial(task('a', 20)), serial(task('b', 1))])
    expect(results).toEqual(['a', 'b'])
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b'])
  })

  it('a failed task rejects its caller without blocking the next', async () => {
    const serial = createSerialQueue()
    const failed = serial(() => Promise.reject(new Error('boom')))
    const next = serial(() => Promise.resolve('ok'))
    await expect(failed).rejects.toThrow('boom')
    expect(await next).toBe('ok')
  })
})
