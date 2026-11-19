// The translation preview's stand-in for webextension-polyfill: a browser page has no extension APIs, so
// this answers them in memory. UI only: storage lives for the page's life, messages to the background
// worker answer nothing, and no tab, permission or network call happens. Any API not listed answers
// `undefined`; every onX event takes listeners and never fires.

type Listener = (...args: unknown[]) => unknown

const event = (): Record<string, (cb?: Listener) => unknown> => {
  const listeners = new Set<Listener>()
  return {
    addListener: (cb) => void (cb && listeners.add(cb)),
    removeListener: (cb) => void (cb && listeners.delete(cb)),
    hasListener: (cb) => (cb ? listeners.has(cb) : false)
  }
}

const area = (): Record<string, unknown> => {
  const data = new Map<string, unknown>()
  return {
    get: async (keys?: string | string[] | Record<string, unknown> | null) => {
      if (keys == null) {
        return Object.fromEntries(data)
      }
      if (typeof keys === 'string') {
        return data.has(keys) ? { [keys]: data.get(keys) } : {}
      }
      if (Array.isArray(keys)) {
        return Object.fromEntries(keys.filter((k) => data.has(k)).map((k) => [k, data.get(k)]))
      }
      return Object.fromEntries(
        Object.entries(keys).map(([k, d]) => [k, data.has(k) ? data.get(k) : d])
      )
    },
    set: async (items: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(items)) {
        data.set(k, v)
      }
    },
    remove: async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        data.delete(k)
      }
    },
    clear: async () => data.clear(),
    onChanged: event()
  }
}

/** Any member not given: an event when named onX, else a call that answers undefined. */
function namespace(given: Record<string, unknown> = {}): Record<string, unknown> {
  return new Proxy(given, {
    get(target, property: string) {
      if (property in target) {
        return target[property]
      }
      if (property === 'then') {
        return undefined
      }
      if (/^on[A-Z]/.test(property)) {
        return (target[property] = event())
      }
      return async () => undefined
    }
  })
}

const port = (): Record<string, unknown> => ({
  name: 'preview',
  postMessage: () => {},
  disconnect: () => {},
  onMessage: event(),
  onDisconnect: event()
})

// The background worker's answers, by request type. The preview is a browser paired with a desktop that
// has Pro, so the panel opens on its chat with every feature; everything else answers nothing.
const FEATURES = {
  pro: true,
  chats: true,
  tools: true,
  connectors: true,
  vault: true,
  browserTasks: true,
  browserChat: 2,
  settingsWatch: true,
  writing: true
}
const ANSWERS: Record<string, unknown> = {
  'desktop.state': {
    mode: 'sync',
    definitive: true,
    paired: true,
    deviceName: 'Chrome on this computer',
    desktopName: 'Your computer',
    features: FEATURES
  },
  'models.inventory': { models: [], active: null },
  'chats.page': { chats: [], next: null }
}

async function answer(message: unknown): Promise<unknown> {
  const type = (message as { payload?: { type?: unknown } } | undefined)?.payload?.type
  return typeof type === 'string' && type in ANSWERS ? { payload: ANSWERS[type] } : undefined
}

const browser = namespace({
  runtime: namespace({
    id: 'translation-preview',
    // Relative, so the panel's own files load from beside the page wherever it is served.
    getURL: (path: string) => path.replace(/^\//, ''),
    getManifest: () => ({ version: '0.0.0', name: 'Off Grid AI' }),
    connect: port,
    sendMessage: answer
  }),
  storage: namespace({ local: area(), session: area(), sync: area(), onChanged: event() }),
  tabs: namespace({
    query: async () => [],
    get: async () => ({ id: 1, url: 'https://example.com', title: '' })
  }),
  permissions: namespace({
    contains: async () => true,
    getAll: async () => ({ permissions: [], origins: [] })
  }),
  i18n: namespace({ getUILanguage: () => navigator.language, getMessage: () => '' })
})

export default browser
