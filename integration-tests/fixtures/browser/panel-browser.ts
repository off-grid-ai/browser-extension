// The browser, in memory, as the side panel sees it through webextension-polyfill. Only the
// browser is fake: the panel's own modules (rpc, library-store, useActiveTab, useRecorder,
// closePanel) run for real against it.
//
//   vi.mock('webextension-polyfill', async () => ({
//     default: (await import('<path>/integration-tests/fixtures/browser/panel-browser')).panelBrowser.browser
//   }))
//
// runtime.sendMessage plays the worker: `worker.answer` returns the reply's payload, and a throw
// is the browser's rejection when no worker is listening. Every envelope sent is kept in
// `worker.sent`. Storage areas keep structured clones and fire onChanged like the browser does.

import type { Request } from '../../../src/shared/messaging/contracts'

type Listener<A extends unknown[]> = (...args: A) => void

/** A browser event: listeners added, removed and fired in order. */
function event<A extends unknown[]>() {
  const listeners = new Set<Listener<A>>()
  return {
    addListener: (listener: Listener<A>) => void listeners.add(listener),
    removeListener: (listener: Listener<A>) => void listeners.delete(listener),
    hasListener: (listener: Listener<A>) => listeners.has(listener),
    emit: (...args: A) => [...listeners].forEach((listener) => listener(...args))
  }
}

type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>
type Keys = string | string[] | Record<string, unknown> | null | undefined

const anyChange = event<[Changes, string]>()

/** One storage area (local, session) as browser.storage keeps it. */
function area(name: string) {
  const data = new Map<string, unknown>()
  const onChanged = event<[Changes]>()
  const changed = (changes: Changes) => {
    if (Object.keys(changes).length > 0) {
      onChanged.emit(changes)
      anyChange.emit(changes, name)
    }
  }
  const pick = (keys: Keys): Record<string, unknown> => {
    if (keys === null || keys === undefined) {
      return Object.fromEntries([...data].map(([k, v]) => [k, structuredClone(v)]))
    }
    const wanted =
      typeof keys === 'string'
        ? { [keys]: undefined }
        : Array.isArray(keys)
          ? Object.fromEntries(keys.map((k) => [k, undefined]))
          : keys
    const out: Record<string, unknown> = {}
    for (const [key, fallback] of Object.entries(wanted)) {
      if (data.has(key)) out[key] = structuredClone(data.get(key))
      else if (fallback !== undefined) out[key] = fallback
    }
    return out
  }
  return {
    get: async (keys?: Keys) => pick(keys),
    set: async (items: Record<string, unknown>) => {
      const changes: Changes = {}
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: data.get(key), newValue: structuredClone(value) }
        data.set(key, structuredClone(value))
      }
      changed(changes)
    },
    remove: async (keys: string | string[]) => {
      const changes: Changes = {}
      for (const key of typeof keys === 'string' ? [keys] : keys) {
        if (data.has(key)) {
          changes[key] = { oldValue: data.get(key) }
          data.delete(key)
        }
      }
      changed(changes)
    },
    clear: async () => {
      const changes: Changes = Object.fromEntries([...data].map(([k, v]) => [k, { oldValue: v }]))
      data.clear()
      changed(changes)
    },
    onChanged,
    /** Test only: forget everything without firing onChanged. */
    reset: () => data.clear()
  }
}

export type WorkerAnswer = (request: Request) => unknown

const NO_WORKER = 'Could not establish connection. Receiving end does not exist.'

export interface FakeTab {
  readonly id?: number
  readonly windowId?: number
  readonly active?: boolean
}

function createPanelBrowser() {
  const worker = {
    /** Every envelope the panel sent with runtime.sendMessage, in order. */
    sent: [] as unknown[],
    /** The worker's reply payload for a request. Throw to play an unreachable worker. */
    answer: ((): unknown => {
      throw new Error(NO_WORKER)
    }) as WorkerAnswer,
    /** The requests (envelope payloads) the panel sent. */
    requests: (): Request[] => worker.sent.map((m) => (m as { payload: Request }).payload),
    /** Frames posted on chat ports the panel opened. */
    posted: [] as unknown[]
  }
  const local = area('local')
  const session = area('session')
  const tabs = {
    /** The tab the panel itself is, when it was opened as a tab. Undefined in a side panel. */
    current: undefined as FakeTab | undefined,
    /** What tabs.query answers: the active tab beside the panel. */
    active: [] as FakeTab[],
    /** Tabs the panel asked the browser to open. */
    created: [] as Array<{ url?: string }>
  }
  const browser = {
    runtime: {
      sendMessage: async (message: unknown) => {
        worker.sent.push(structuredClone(message))
        const payload = await worker.answer((message as { payload: Request }).payload)
        return { payload }
      },
      connect: (_info?: { name?: string }) => {
        const onMessage = event<[unknown]>()
        const onDisconnect = event<[]>()
        return {
          onMessage,
          onDisconnect,
          postMessage: (frame: unknown) => void worker.posted.push(structuredClone(frame)),
          disconnect: () => undefined
        }
      },
      getURL: (path: string) => `chrome-extension://offgrid-test/${path}`
    },
    storage: { local, session, onChanged: anyChange },
    tabs: {
      getCurrent: async () => tabs.current,
      query: async () => tabs.active,
      create: async (props: { url?: string }) => {
        tabs.created.push(props)
        return { id: 1000 + tabs.created.length, ...props }
      },
      onActivated: event<[{ tabId: number; windowId: number }]>(),
      onRemoved: event<[number]>()
    },
    windows: {
      get: async (id: number) => ({ id, type: 'normal' as const })
    }
  }
  return {
    browser,
    worker,
    tabs,
    /** Forget what the last test sent, stored and opened. Listeners stay, as in a live panel. */
    reset() {
      worker.sent = []
      worker.posted = []
      worker.answer = () => {
        throw new Error(NO_WORKER)
      }
      local.reset()
      session.reset()
      tabs.current = undefined
      tabs.active = []
      tabs.created = []
    }
  }
}

/** One browser per test file (the module is loaded once per file). */
export const panelBrowser = createPanelBrowser()
