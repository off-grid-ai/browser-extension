// Chrome stops an extension's service worker after about 30 s with no extension API activity.
// An agent step is one non-streaming request to the model, and a large local model can take
// minutes on it, so the worker was stopped mid-run and the panel showed "The connection to
// Off Grid AI Desktop dropped". While work is in flight, an API call every 20 s keeps it
// alive (Chrome's documented workaround). Pure: the worker supplies the call and the timers.

export const KEEP_ALIVE_MS = 20_000

export interface KeepAliveDeps {
  tick(): void
  every(ms: number, fn: () => void): () => void
}

/** Runs `work`, ticking every KEEP_ALIVE_MS until it settles, then stops. */
export async function keepAliveWhile<T>(deps: KeepAliveDeps, work: () => Promise<T>): Promise<T> {
  const stop = deps.every(KEEP_ALIVE_MS, deps.tick)
  try {
    return await work()
  } finally {
    stop()
  }
}
