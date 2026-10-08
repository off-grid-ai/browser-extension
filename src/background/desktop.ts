// The one desktop link the worker uses (shared/desktop/select.ts decides which answers).
//
// The bridge's key pair lives in IndexedDB: a CryptoKey is stored structurally, so the
// non-extractable private key can be used after a restart but never read, not even by us.
// A shell, excluded from coverage.

import browser from 'webextension-polyfill'
import {
  createBridgeLink,
  type BridgeIdentity,
  type BridgeKeyStore
} from '@shared/desktop/bridge-link'
import { cached, createSelectingLink, probeBridge } from '@shared/desktop/select'
import { createStubLink } from '@shared/desktop/stub-link'
import type { DesktopLink, KeyValueStore } from '@shared/desktop/link'
import { parsePrefs, PREFS_KEY } from '@shared/prefs/prefs'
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

const storage: KeyValueStore = {
  get: async (key) => (await browser.storage.local.get(key))[key],
  set: (key, value) => browser.storage.local.set({ [key]: value })
}

function browserName(): string {
  const ua = navigator.userAgent
  const name = /Firefox\//.test(ua)
    ? 'Firefox'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : 'Chromium'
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

export const desktop: DesktopLink = createSelectingLink({
  bridge: createBridgeLink({
    transport: fetchTransport,
    keys: bridgeKeys,
    deviceName,
    now: Date.now,
    newId: () => crypto.randomUUID().replaceAll('-', '')
  }),
  demo: () => createStubLink(storage, Date.now, { deviceName }),
  demoEnabled: async () =>
    parsePrefs((await browser.storage.local.get(PREFS_KEY))[PREFS_KEY]).desktopDemo,
  bridgeUp: cached(probeBridge(fetchTransport), Date.now, { key: gatewayAddress }),
  deviceName
})
