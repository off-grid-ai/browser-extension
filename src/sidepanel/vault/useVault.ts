// The panel's handle on the vault. A shell (excluded from coverage): requests are the vault
// protocol, validated in shared/vault, answered by the desktop link in the worker.
//
// Nothing secret is kept here beyond what one open item view shows. Lists carry no secrets.

import { useCallback, useEffect, useState } from 'react'
import type { FillResult, SiteInfo } from '@shared/messaging/contracts'
import { newRequestId } from '@shared/vault/correlator'
import type {
  EntryKind,
  ItemSummary,
  MatchEntry,
  VaultRequest,
  VaultResponse,
  VaultState
} from '@shared/vault/protocol'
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
  readonly state: VaultState | 'checking' | 'unreachable'
  readonly items: readonly ItemSummary[]
  readonly site: SiteInfo
  readonly matches: readonly MatchEntry[]
  readonly notice: string | null
  setNotice(notice: string | null): void
  refresh(): Promise<void>
  unlock(): Promise<void>
  lock(): Promise<void>
  fill(uuid: string, isTrusted: boolean): Promise<void>
}

export function useVault(filter: { kind?: EntryKind; query: string }): VaultHandle {
  const [state, setState] = useState<VaultHandle['state']>('checking')
  const [items, setItems] = useState<ItemSummary[]>([])
  const [site, setSite] = useState<SiteInfo>({ origin: null, forms: [] })
  const [matches, setMatches] = useState<MatchEntry[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const status = await vaultCall({ type: 'status' })
    if (status?.type !== 'status') {
      setState('unreachable')
      return
    }
    setState(status.state)
    if (status.state !== 'unlocked') {
      setItems([])
      setMatches([])
      return
    }
    const list = await vaultCall({
      type: 'list',
      ...(filter.kind ? { kind: filter.kind } : {}),
      ...(filter.query.trim() ? { query: filter.query.trim() } : {})
    })
    setItems(list?.type === 'items' ? [...list.entries] : [])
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

  const unlock = useCallback(async () => {
    await vaultCall({ type: 'requestUnlock' })
    await refresh()
  }, [refresh])

  const lock = useCallback(async () => {
    await vaultCall({ type: 'lock' })
    await refresh()
  }, [refresh])

  const fill = useCallback(async (uuid: string, isTrusted: boolean) => {
    const result = await rpc<FillResult>({ type: 'vault.fill', uuid, isTrusted })
    setNotice(
      result?.ok
        ? `Filled ${result.filled} field${result.filled === 1 ? '' : 's'}.`
        : (result?.reason ?? 'Not filled.')
    )
  }, [])

  return { state, items, site, matches, notice, setNotice, refresh, unlock, lock, fill }
}
