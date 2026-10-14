import { describe, expect, it } from 'vitest'
import { createSettingsWatch } from './settings-watch'

/**
 * A desktop's settings version as the desktop serves it: `watch` answers at once when the caller
 * is behind, otherwise holds until `change()`. `away` makes it answer null, as an unpaired, offline
 * or older desktop does.
 */
function fakeDesktop() {
  let version = 100
  let away = false
  const held: Array<() => void> = []
  let calls = 0
  return {
    watch(since?: number): Promise<number | null> {
      calls += 1
      if (away) return Promise.resolve(null)
      if (since !== version) return Promise.resolve(version)
      return new Promise((resolve) => held.push(() => resolve(away ? null : version)))
    },
    change() {
      version += 1
      for (const wake of held.splice(0)) wake()
    },
    setAway(value: boolean) {
      away = value
      for (const wake of held.splice(0)) wake()
    },
    calls: () => calls
  }
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('one settings watch for the whole panel', () => {
  it('tells every open section when the desktop changes, and only then', async () => {
    const desktop = fakeDesktop()
    const waits: number[] = []
    const watch = createSettingsWatch({
      watch: desktop.watch,
      wait: async (ms) => void waits.push(ms),
      fallbackMs: 30_000
    })
    const text: string[] = []
    const voice: string[] = []
    watch.subscribe(() => text.push('changed'))
    watch.subscribe(() => voice.push('changed'))
    await settle()

    // Learning the version is not a change: both sections read when they opened.
    expect(text).toEqual([])
    // Two sections, one request held open.
    expect(desktop.calls()).toBe(2)

    desktop.change()
    await settle()
    expect(text).toEqual(['changed'])
    expect(voice).toEqual(['changed'])
    expect(waits).toEqual([])
  })

  it('falls back to a slow refresh while the desktop cannot be watched, then watches again', async () => {
    const desktop = fakeDesktop()
    desktop.setAway(true)
    let release!: () => void
    const waits: number[] = []
    const watch = createSettingsWatch({
      watch: desktop.watch,
      wait: (ms) =>
        new Promise((resolve) => {
          waits.push(ms)
          release = resolve
        }),
      fallbackMs: 30_000
    })
    const reads: string[] = []
    watch.subscribe(() => reads.push('changed'))
    await settle()
    expect(waits).toEqual([30_000])
    expect(reads).toEqual([])

    // The fallback interval passes: sections re-read, and the watch is tried again.
    desktop.setAway(false)
    release()
    await settle()
    expect(reads).toEqual(['changed'])

    desktop.change()
    await settle()
    expect(reads).toEqual(['changed', 'changed'])
  })

  it('treats an answer that is not a version as a desktop it cannot watch', async () => {
    const waits: number[] = []
    const reads: string[] = []
    const watch = createSettingsWatch({
      watch: async () => ({ temperature: 0.7 }) as unknown as number,
      wait: (ms) => {
        waits.push(ms)
        return new Promise(() => undefined)
      },
      fallbackMs: 30_000
    })
    watch.subscribe(() => reads.push('changed'))
    await settle()
    expect(waits).toEqual([30_000])
    expect(reads).toEqual([])
  })

  it('stops watching once no section is open', async () => {
    const desktop = fakeDesktop()
    const watch = createSettingsWatch({
      watch: desktop.watch,
      wait: async () => undefined,
      fallbackMs: 30_000
    })
    const unsubscribe = watch.subscribe(() => undefined)
    await settle()
    unsubscribe()
    desktop.change()
    await settle()
    const callsAfterClose = desktop.calls()
    desktop.change()
    await settle()
    expect(desktop.calls()).toBe(callsAfterClose)
  })
})
