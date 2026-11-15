// The one desktop link the worker uses (shared/desktop/select.ts decides which answers).
//
// The bridge's key pair lives in IndexedDB: a CryptoKey is stored structurally, so the
// non-extractable private key can be used after a restart but never read, not even by us.
// A shell, excluded from coverage.

import {
  createBridgeLink,
  type BridgeIdentity,
  type BridgeKeyStore
} from '@shared/desktop/bridge-link'
import { cached, createSelectingLink, probeBridge } from '@shared/desktop/select'
import type { DesktopLink } from '@shared/desktop/link'
import { fetchTransport, gatewayAddress } from './transport'

const DB = 'offgrid-bridge'
const STORE = 'identity'
const KEY = 'self'

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idb<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest
): Promise<T> {
  const conn = await db()
  return new Promise<T>((resolve, reject) => {
    const req = run(conn.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result as T)
    req.onerror = () => reject(req.error)
  }).finally(() => conn.close())
}

/** The browser's own brand ("Google Chrome", "Brave"…) where Chromium reports one. */
function brandName(): string | null {
  const brands = (navigator as { userAgentData?: { brands?: { brand: string }[] } }).userAgentData
    ?.brands
  const own = brands?.find((b) => !/Chromium|Not.?A.?Brand/i.test(b.brand))
  return own ? own.brand.replace(/^Google |^Microsoft /, '') : null
}

function browserName(): string {
  const ua = navigator.userAgent
  const name = /Firefox\//.test(ua)
    ? 'Firefox'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : (brandName() ?? 'Chromium')
  return `${name} extension`
}

const deviceName = browserName()

/** This browser's bridge identity (non-extractable key pair and pairing), in IndexedDB. */
export const bridgeKeys: BridgeKeyStore = {
  load: async () => (await idb<BridgeIdentity | undefined>('readonly', (s) => s.get(KEY))) ?? null,
  save: async (identity) => {
    await idb('readwrite', (s) => s.put(identity, KEY))
  }
}

const bridge = createBridgeLink({
  transport: fetchTransport,
  keys: bridgeKeys,
  deviceName,
  now: Date.now,
  newId: () => crypto.randomUUID().replaceAll('-', '')
})

export const desktop: DesktopLink = createSelectingLink({
  bridge,
  hasPairing: () => bridge.hasPairing(),
  bridgeUp: cached(probeBridge(fetchTransport), Date.now, { key: gatewayAddress }),
  deviceName
})
