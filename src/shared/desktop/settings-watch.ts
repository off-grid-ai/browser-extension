// One watch on the desktop's settings for the whole panel, shared by every open Settings section.
//
// The panel used to re-read each open section every five seconds. A desktop text read rebuilds
// its model catalogue and parses model file headers, so that polling cost the desktop seconds of
// main-thread time a minute. Now the panel holds one `settings.watch` request open; the desktop
// answers when something a Settings screen shows changes, and every section re-reads then.
//
// A null answer means there is nothing to watch right now: not paired, the desktop is away, or it
// is an older desktop that does not announce `settings.watch`. Sections are then refreshed on a
// slow fallback instead, so an older desktop still shows its changes, only later.

export interface SettingsWatchOptions {
  /** The desktop's version once it differs from `since`, or null when it cannot be watched. */
  watch(since?: number): Promise<number | null>
  wait(ms: number): Promise<void>
  /** How often sections re-read when the desktop cannot be watched. */
  readonly fallbackMs: number
}

export interface SettingsWatch {
  /** Calls `changed` whenever the desktop's settings may have changed. Returns an unsubscribe. */
  subscribe(changed: () => void): () => void
}

export function createSettingsWatch(opts: SettingsWatchOptions): SettingsWatch {
  const listeners = new Set<() => void>()
  let running = false

  const notify = (): void => {
    for (const listener of [...listeners]) {
      listener()
    }
  }

  async function run(): Promise<void> {
    running = true
    let since: number | undefined
    try {
      while (listeners.size > 0) {
        const answer: unknown = await opts.watch(since).catch(() => null)
        if (listeners.size === 0) {
          break
        }
        // Only a version number is an answer; anything else means the desktop cannot be watched.
        const version = typeof answer === 'number' && Number.isFinite(answer) ? answer : null
        if (version === null) {
          since = undefined
          await opts.wait(opts.fallbackMs)
          if (listeners.size > 0) {
            notify()
          }
          continue
        }
        // The first answer only learns the version: every section has just read on mount.
        if (since !== undefined && version !== since) {
          notify()
        }
        since = version
      }
    } finally {
      running = false
    }
  }

  return {
    subscribe(changed) {
      listeners.add(changed)
      if (!running) {
        void run()
      }
      return () => {
        listeners.delete(changed)
      }
    }
  }
}
