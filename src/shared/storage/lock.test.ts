import { describe, expect, it } from 'vitest'
import { exclusive, type LockManagerLike } from './lock'

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('exclusive', () => {
  it('runs work under one name one at a time, in the order it was asked', async () => {
    const lock = exclusive()
    const log: string[] = []
    const job = (id: string) => async () => {
      log.push(`start ${id}`)
      await later()
      log.push(`end ${id}`)
      return id
    }
    const done = await Promise.all([lock('a', job('1')), lock('a', job('2'))])
    expect(done).toEqual(['1', '2'])
    expect(log).toEqual(['start 1', 'end 1', 'start 2', 'end 2'])
  })

  it('lets different names run side by side, and a failure does not block the next', async () => {
    const lock = exclusive()
    const log: string[] = []
    const failing = lock('a', async () => {
      await later()
      throw new Error('synthetic failure')
    })
    const other = lock('b', async () => void log.push('b'))
    const next = lock('a', async () => void log.push('a'))
    await expect(failing).rejects.toThrow('synthetic failure')
    await Promise.all([other, next])
    expect(log).toEqual(['b', 'a'])
  })

  it('uses the browser lock manager when there is one', async () => {
    const names: string[] = []
    const locks: LockManagerLike = {
      request: (name, callback) => {
        names.push(name)
        return callback()
      }
    }
    expect(await exclusive(locks)('library', async () => 7)).toBe(7)
    expect(names).toEqual(['library'])
  })
})
