// Pairing this browser with Off Grid AI Desktop: the one link that carries the vault, synced
// chats and the desktop's tools. Used by Settings and by the vault's not-paired state.

import { useCallback, useEffect, useState } from 'react'
import type { LinkState } from '@shared/desktop/link'
import { rpc } from './rpc'
import { Row, Spinner } from './ui'

export function usePairing() {
  const [state, setState] = useState<LinkState | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    setState(await rpc<LinkState>({ type: 'desktop.state' }))
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  const pair = useCallback(async () => {
    const r = await rpc<{ code: string }>({ type: 'desktop.pair' })
    setCode(r?.code ?? null)
    await refresh()
  }, [refresh])
  return { state, code, pair, refresh }
}

export function PairButton(props: { onPaired?: () => void; label?: string }) {
  const { pair } = usePairing()
  return (
    <button
      type="button"
      onClick={() => void pair().then(props.onPaired)}
      className="rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background active:scale-95"
    >
      {props.label ?? 'Pair with desktop'}
    </button>
  )
}

export function DesktopSettings() {
  const { state, code, pair } = usePairing()
  if (!state) {
    return (
      <p className="flex items-center gap-2 pt-4 text-meta text-text-muted">
        <Spinner /> Checking the desktop link
      </p>
    )
  }
  return (
    <>
      <Row
        label={state.desktopName}
        hint={state.paired ? `Paired as "${state.deviceName}"` : 'Not paired'}
      >
        {state.paired ? (
          <span className="text-label uppercase tracking-wider text-primary">Paired</span>
        ) : (
          <button
            type="button"
            onClick={() => void pair()}
            className="rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background"
          >
            Pair
          </button>
        )}
      </Row>
      {code && (
        <p className="py-2 text-meta text-text-secondary">
          Pairing code: <span className="text-text">{code}</span>. Confirm the same words in Off
          Grid AI Desktop.
        </p>
      )}
      <p className="pt-3 text-meta leading-relaxed text-text-muted">
        One link carries your vault, chats and the desktop's tools, the same sync your phone uses.
        Vault entries stay in the desktop; this browser asks for one at a time.
        {state.mode === 'stub' &&
          ' This build talks to a stub desktop with demo data until the sync transport ships (docs/SYNC_BRIDGE.md).'}
      </p>
    </>
  )
}
