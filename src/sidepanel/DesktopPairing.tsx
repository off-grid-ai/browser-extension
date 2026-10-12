// Pairing this browser with Off Grid AI Desktop: the one private link that carries the vault,
// synced chats and the desktop's tools. Used by Settings and by the vault's not-paired state.
//
// The flow mirrors pairing a phone: both sides show the same six words, and the user
// confirms them in the desktop's own window. Matching words mean nothing sat in between.

import { useCallback, useEffect, useReducer, useState } from 'react'
import browser from 'webextension-polyfill'
import { PREFS_KEY } from '@shared/prefs/prefs'
import { Check, Desktop, Minus } from '@phosphor-icons/react'
import type { LinkState } from '@shared/desktop/link'
import { featureRows } from '@shared/desktop/summary'
import type { Prefs } from '@shared/prefs/prefs'
import { rpc } from './rpc'
import { Spinner } from './ui'
import { panelGate } from './panel-gate'

const POLL_MS = 1500

export function usePairing(onPaired?: () => void) {
  const [state, setState] = useState<LinkState | null>(null)
  const [gate, updateGate] = useReducer(panelGate, 'pending')
  const [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    const result = await rpc<LinkState>({ type: 'desktop.state' })
    setState(result)
    updateGate(result)
  }, [])
  useEffect(() => {
    void refresh()
    const changed = (changes: Record<string, browser.Storage.StorageChange>) => {
      if (changes[PREFS_KEY]) {
        void refresh()
      }
    }
    browser.storage.local.onChanged.addListener(changed)
    return () => browser.storage.local.onChanged.removeListener(changed)
  }, [refresh])

  // While the desktop shows its dialog, watch for the answer.
  const waiting = state?.pairing === 'waiting'
  useEffect(() => {
    if (!waiting) {
      return
    }
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, refresh])

  const paired = state?.paired ?? false
  useEffect(() => {
    if (paired && code) {
      setCode(null)
      onPaired?.()
    }
  }, [paired, code, onPaired])

  const pair = useCallback(async () => {
    const r = await rpc<{ code?: string; error?: string }>({ type: 'desktop.pair' })
    setCode(r?.code ?? null)
    setError(r?.code ? null : (r?.error ?? 'Could not reach Off Grid AI Desktop.'))
    await refresh()
  }, [refresh])
  return { state, gate, code, error, pair, refresh }
}

function PrimaryButton(props: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="og-press rounded-md bg-primary px-3 py-1.5 text-label uppercase tracking-wider text-background"
    >
      {props.children}
    </button>
  )
}

/** The pairing flow, whatever state the link is in. */
export function PairingCard(props: { onPaired?: () => void }) {
  const { state, code, error, pair, refresh } = usePairing(props.onPaired)
  if (!state) {
    return (
      <p className="flex items-center gap-2 text-meta text-text-muted">
        <Spinner /> Checking for Off Grid AI Desktop
      </p>
    )
  }
  if (state.mode === 'unavailable') {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-h3 leading-relaxed text-text-secondary">
          Check the desktop address in General settings. Start Off Grid AI Desktop at that address,
          connect the private network, then try again. If it is running, update it to the latest
          version.
        </p>
        <PrimaryButton onClick={() => void refresh()}>Retry</PrimaryButton>
      </div>
    )
  }
  if (state.paired && !state.features?.pro) {
    return (
      <div className="flex flex-col items-start gap-3" role="status">
        <p className="text-h3 leading-relaxed text-text-secondary">
          The browser extension is part of Off Grid AI Pro. Activate Pro in Off Grid AI Desktop,
          then check again.
        </p>
        <PrimaryButton onClick={() => void refresh()}>Check again</PrimaryButton>
      </div>
    )
  }
  if (state.pairing === 'waiting' && code) {
    return (
      <div className="og-rise flex flex-col gap-2" role="status">
        <p className="text-meta text-text-secondary">
          Check that Off Grid AI Desktop shows the same six words, then choose Pair there.
        </p>
        <p className="rounded-md border border-border-light bg-surface px-3 py-2 text-h3 tracking-wide text-text">
          {code.split('-').join(' ')}
        </p>
        <p className="flex items-center gap-2 text-meta text-text-muted">
          <Spinner /> Waiting for the desktop
        </p>
      </div>
    )
  }
  return (
    <div className="flex flex-col items-start gap-2">
      {state.pairing === 'declined' && (
        <p className="text-meta text-text-muted">Pairing was declined in the desktop.</p>
      )}
      {(state.pairing === 'failed' || error) && (
        <p className="text-meta text-text-muted">{error ?? 'Pairing did not finish. Try again.'}</p>
      )}
      <PrimaryButton onClick={() => void pair()}>Pair with desktop</PrimaryButton>
    </div>
  )
}

export function DesktopSettings(_props: {
  prefs: Prefs
  onPrefs: (change: Partial<Prefs>) => void
}) {
  const { state, refresh } = usePairing()
  if (!state) {
    return (
      <p className="flex items-center gap-2 pt-4 text-meta text-text-muted">
        <Spinner /> Checking the desktop link
      </p>
    )
  }
  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-border py-3">
        <Desktop size={18} className="shrink-0 text-text-muted" />
        <div className="min-w-0 flex-1">
          <div className="text-h3 text-text-secondary">{state.desktopName}</div>
          <div className="text-meta text-text-muted">
            {state.paired ? `Paired as "${state.deviceName}"` : 'Not paired'}
          </div>
        </div>
        {state.paired && (
          <span className="text-label uppercase tracking-wider text-primary">Paired</span>
        )}
      </div>
      {(!state.paired || !state.features?.pro) && (
        <div className="py-3">
          <PairingCard onPaired={() => void refresh()} />
        </div>
      )}
      {state.paired && state.features && (
        <ul className="py-1">
          {featureRows(state.features).map((row) => (
            <li
              key={row.label}
              className="flex items-center justify-between gap-3 border-b border-border py-2"
            >
              <span className="flex items-center gap-2 text-meta text-text-secondary">
                {row.on ? (
                  <Check size={12} weight="bold" className="text-primary" />
                ) : (
                  <Minus size={12} className="text-text-muted" />
                )}
                {row.label}
              </span>
              {row.note && <span className="text-label text-text-muted">{row.note}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="pt-3 text-meta leading-relaxed text-text-muted">
        Paired requests are encrypted between this browser and Off Grid AI Desktop. This browser
        does not count toward your synced device limit.
      </p>
    </>
  )
}
