// Small helpers shared by the stub's stores: an in-memory KeyValueStore and a serial queue.

import type { KeyValueStore } from '../../../src/shared/desktop/link'

/**
 * An in-memory KeyValueStore. Values are deep-copied in and out (structured clone, like
 * browser.storage), so a caller mutating what it read cannot corrupt what is stored.
 */
export function createMemoryStore(initial: Record<string, unknown> = {}): KeyValueStore {
  const data = new Map<string, unknown>(Object.entries(initial))
  return {
    get: (key) => Promise.resolve(structuredClone(data.get(key))),
    set: (key, value) => {
      data.set(key, structuredClone(value))
      return Promise.resolve()
    }
  }
}

/**
 * Run async tasks one at a time, in call order. Every stub store is load-modify-save, so two
 * overlapping writes would otherwise lose one of them. A failed task does not block the next.
 */
export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task)
    tail = run.catch(() => undefined)
    return run
  }
}
