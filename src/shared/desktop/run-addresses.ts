// Browser session pointers identify Desktop runs; they do not own execution state.
import type { Exclusive } from '../storage/lock'
interface Store {
  get(key: string): Promise<Record<string, unknown>>
  set(values: Record<string, unknown>): Promise<void>
  remove(key: string): Promise<void>
}
export function runAddresses(store: Store, lock: Exclusive) {
  const key = (id: string) => `offgrid.chat-run:${id}`
  const read = async (id: string) => {
    const value = (await store.get(key(id)))[key(id)]
    return typeof value === 'string' ? value : undefined
  }
  return {
    read,
    set: (id: string, run: string) =>
      lock(key(id), async () => {
        const previous = await read(id)
        await store.set({ [key(id)]: run })
        return previous
      }),
    replace: (id: string, expected: string, previous?: string) =>
      lock(key(id), async () => {
        if ((await read(id)) !== expected) {
          return
        }
        if (previous) {
          await store.set({ [key(id)]: previous })
        } else {
          await store.remove(key(id))
        }
      })
  }
}
