// The panel's handle on the vault. A shell (excluded from coverage): requests are the vault
// protocol, validated in shared/vault, answered by the desktop link in the worker.
//
// Nothing secret is kept here beyond what one open item view shows. Lists carry no secrets.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { FillResult, SiteInfo } from '@shared/messaging/contracts'
import { newRequestId } from '@shared/vault/correlator'
import type {
  EntryKind,
  ItemSummary,
  MatchEntry,
  VaultRequest,
  VaultResponse
} from '@shared/vault/protocol'
import { keepsNewerItems } from '@shared/vault/card'
import { vaultGate, type VaultGate } from '@shared/vault/gate'
import { waitForUnlock } from '@shared/vault/wait-unlock'
import { STILL_LOCKED_COPY, UNLOCK_IN_DESKTOP_COPY } from '@shared/vault/copy'
import { rpc } from '../rpc'

type WithoutId<T> = T extends { id: string } ? Omit<T, 'id'> : never
export type VaultCall = WithoutId<VaultRequest>

export async function vaultCall(request: VaultCall): Promise<VaultResponse | null> {
  return rpc<VaultResponse>({
    type: 'vault',
    request: { ...request, id: newRequestId() } as VaultRequest
  })
}

export interface VaultHandle {
  readonly state: VaultGate | 'checking'
  readonly items: readonly ItemSummary[]
  /** The desktop has answered the item list since the vault unlocked; until then, loading. */
  readonly listed: boolean
  readonly site: SiteInfo
  readonly matches: readonly MatchEntry[]
  readonly notice: string | null
  setNotice(notice: string | null): void
  refresh(): Promise<void>
  unlock(): Promise<void>
  lock(): Promise<void>
  /** Fills, reports the outcome in `notice`, and returns it. */
  fill(uuid: string, isTrusted: boolean): Promise<{ ok: boolean; text: string }>
  /** Desktop was asked to show its vault window and has not opened the vault yet. */
  readonly waiting: boolean
  /** This desktop keeps API keys, card PINs and notes on every item. */
  readonly newerItems: boolean
}

/** How often the screen re-reads the vault's state: a lock made in Desktop, or a block lifted there. */
const LOCK_CHECK_MS = 3_000

export function useVault(filter: { kind?: EntryKind; query: string }): VaultHandle {
  const [state, setState] = useState<VaultHandle['state']>('checking')
  const [items, setItems] = useState<ItemSummary[]>([])
  const [listed, setListed] = useState(false)
  const [site, setSite] = useState<SiteInfo>({ origin: null, forms: [] })
  const [matches, setMatches] = useState<MatchEntry[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [newerItems, setNewerItems] = useState(false)

  const refresh = useCallback(async () => {
    const status = await vaultCall({ type: 'status' })
    const gate = vaultGate(status)
    setNewerItems(keepsNewerItems(status))
    setState(gate)
    if (gate !== 'unlocked') {
      setItems([])
      setListed(false)
      setMatches([])
      return
    }
    const list = await vaultCall({
      type: 'list',
      ...(filter.kind ? { kind: filter.kind } : {}),
      ...(filter.query.trim() ? { query: filter.query.trim() } : {})
    })
    setItems(list?.type === 'items' ? [...list.entries] : [])
    setListed(true)
    const here = await rpc<SiteInfo>({ type: 'vault.site' })
    setSite(here ?? { origin: null, forms: [] })
    if (here?.origin) {
      const found = await vaultCall({ type: 'match', origin: here.origin })
      setMatches(found?.type === 'matches' ? [...found.entries] : [])
    } else {
      setMatches([])
    }
  }, [filter.kind, filter.query])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Coming back to the panel (after unlocking or locking in the desktop) shows the new state.
  useEffect(() => {
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  // While open, follow a lock made in the desktop (or by its timer): what was shown must go.
  // While blocked, follow the fix made there (Desktop opened, the vault set up, Pro activated):
  // the side panel does not get focus back when the person returns to the browser.
  useEffect(() => {
    if (state === 'checking') {
      return
    }
    const timer = setInterval(() => {
      void vaultCall({ type: 'status' }).then((r) => {
        if (vaultGate(r) !== state) {
          void refresh()
        }
      })
    }, LOCK_CHECK_MS)
    return () => clearInterval(timer)
  }, [state, refresh])

  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const unlock = useCallback(async () => {
    setWaiting(true)
    setNotice(UNLOCK_IN_DESKTOP_COPY)
    await vaultCall({ type: 'requestUnlock' })
    // The password is typed in the desktop's window; follow it there until it unlocks.
    const opened = await waitForUnlock({
      gate: async () => vaultGate(await vaultCall({ type: 'status' })),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      stopped: () => !mounted.current,
      now: Date.now
    })
    if (mounted.current) {
      setWaiting(false)
      setNotice(opened ? null : STILL_LOCKED_COPY)
      await refresh()
    }
  }, [refresh])

  const lock = useCallback(async () => {
    await vaultCall({ type: 'lock' })
    await refresh()
  }, [refresh])

  const fill = useCallback(async (uuid: string, isTrusted: boolean) => {
    const result = await rpc<FillResult>({ type: 'vault.fill', uuid, isTrusted })
    const outcome = result?.ok
      ? { ok: true, text: `Filled ${result.filled} field${result.filled === 1 ? '' : 's'}.` }
      : { ok: false, text: result?.reason ?? 'Not filled.' }
    setNotice(outcome.text)
    return outcome
  }, [])

  return {
    state,
    items,
    listed,
    site,
    matches,
    notice,
    setNotice,
    refresh,
    unlock,
    lock,
    fill,
    waiting,
    newerItems
  }
}
