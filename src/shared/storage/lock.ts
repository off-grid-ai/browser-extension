// One writer at a time for a piece of shared state.
//
// Extension storage has no transactions: two contexts that each read, change and write the same
// key lose whichever write lands first. The Web Locks API is shared by the extension's worker and
// its pages (one origin), so a change made under a named lock always starts from the latest value.
// Where there is no LockManager (tests, an old browser) the lock still orders work in this context.

/** The part of `navigator.locks` used here. */
export interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>
}

/** Runs `work` alone under `name`: callers queue in the order they asked. */
export type Exclusive = <T>(name: string, work: () => Promise<T>) => Promise<T>

export function exclusive(locks?: LockManagerLike): Exclusive {
  if (locks) {
    return (name, work) => locks.request(name, work)
  }
  const tails = new Map<string, Promise<unknown>>()
  return <T>(name: string, work: () => Promise<T>): Promise<T> => {
    const prior = tails.get(name) ?? Promise.resolve()
    const run = prior.then(work, work)
    const tail = run.catch(() => undefined)
    tails.set(name, tail)
    void tail.then(() => {
      if (tails.get(name) === tail) {
        tails.delete(name)
      }
    })
    return run
  }
}
