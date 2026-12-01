// Pairing this browser with Off Grid AI Desktop: the one private link that carries the vault,
// synced chats and the desktop's tools. Used by Settings and by the vault's not-paired state.
//
// The flow mirrors pairing a phone: both sides show the same six words, and the user
// confirms them in the desktop's own window. Matching words mean nothing sat in between.

import { useCallback, useContext, useEffect, useReducer, useState } from 'react'
import browser from 'webextension-polyfill'
import { PREFS_KEY } from '@shared/prefs/prefs'
import { Check, Desktop, LinkBreak, Minus } from '@phosphor-icons/react'
import { LICENCE_ACTION_LABEL, licenceLine } from '@offgrid/features/access'
import type { LinkFeatures, LinkState } from '@shared/desktop/link'
import { featureRows, type FeatureStep } from '@shared/desktop/summary'
import { pairingEndLine } from '@shared/desktop/pairing-end'
import type { VaultState } from '@shared/vault/types'
import type { Prefs } from '@shared/prefs/prefs'
import { motion, useReducedMotion } from 'motion/react'
import { TextMorph } from '@offgrid/operator-ui/operator/motion/text-morph'
import { rpc } from './rpc'
import { IconButton } from './IconButton'
import { panelGate } from './panel-gate'
import { EASE, Pill, TAP, useArrive } from './alive-controls'
import { Working } from './alive-states'
import { Button } from './Button'
import { PanelNavContext } from './PanelNav'
import { useSiteAccess } from './useSiteAccess'
import { vaultCall } from './vault/useVault'
import { DesktopAway, NeedsPro } from './DesktopPairingStates'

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
  const unpair = useCallback(async () => {
    await rpc({ type: 'desktop.unpair' })
    await refresh()
  }, [refresh])
  return { state, gate, code, error, pair, unpair, refresh }
}

function PrimaryButton(props: { onClick: () => void; children: string }) {
  return (
    <motion.button
      type="button"
      whileTap={TAP}
      onClick={props.onClick}
      className="rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-shadow duration-300 hover:shadow-[0_0_22px_-6px_rgb(var(--og-rgb-primary)/0.95)]"
    >
      {props.children}
    </motion.button>
  )
}

/** The six words, one after another, in a box that breathes while the desktop decides. */
function PairingWords(props: { readonly code: string }) {
  const reduced = useReducedMotion()
  const words = props.code.split('-')
  return (
    <p className="relative rounded-md border border-border-light bg-surface/70 px-3 py-2 text-h3 tracking-wide text-text backdrop-blur-sm">
      {!reduced && (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-md shadow-[inset_0_0_0_1px_rgb(var(--og-rgb-primary)/0.45),0_0_26px_-8px_rgb(var(--og-rgb-primary)/0.8)]"
          animate={{ opacity: [0.25, 1, 0.25] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
      {words.map((word, index) => (
        <span key={`${index}-${word}`}>
          {index > 0 && ' '}
          <motion.span
            className="inline-block"
            {...(reduced
              ? {}
              : {
                  initial: { opacity: 0, y: 6, filter: 'blur(6px)' },
                  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
                  transition: { duration: 0.5, ease: EASE, delay: 0.1 + index * 0.09 }
                })}
          >
            {word}
          </motion.span>
        </span>
      ))}
    </p>
  )
}

/** The pairing flow, whatever state the link is in. */
export function PairingCard(props: { onPaired?: () => void }) {
  const { state, code, error, pair, refresh } = usePairing(props.onPaired)
  const arrive = useArrive()
  if (!state) {
    return <Working className="">Checking for Off Grid AI Desktop</Working>
  }
  if (state.mode === 'unavailable') {
    // A pairing kept from before means the app is here: Open leads, else Get.
    return <DesktopAway have={!state.definitive} onRetry={() => void refresh()} />
  }
  if (state.paired && !state.features?.pro) {
    return <NeedsPro onCheck={() => void refresh()} />
  }
  if (state.pairing === 'waiting' && code) {
    return (
      <motion.div key="waiting" {...arrive()} className="flex flex-col gap-2" role="status">
        <p className="text-meta text-text-secondary">
          Check that Off Grid AI Desktop shows the same six words, then choose Pair there.
        </p>
        <PairingWords code={code} />
        <Working className="">Waiting for the desktop</Working>
      </motion.div>
    )
  }
  return <PairStart state={state} error={error} onPair={() => void pair()} />
}

/** Not paired: how the last try ended (or that Desktop removed this browser), and the button. */
function PairStart(props: { state: LinkState; error: string | null; onPair: () => void }) {
  const { state, error } = props
  const arrive = useArrive()
  // How the last try ended, in one line with the next step; a request that never reached the
  // desktop says its own reason.
  // A browser removed in Desktop says so (the shared licence line), and its step is Pair again.
  const removed = state.removed
    ? licenceLine({ hasAccess: false, subject: 'browser', removedBy: '' })
    : null
  const ended =
    error ??
    (state.pairing && state.pairing !== 'waiting' ? pairingEndLine(state.pairing) : null) ??
    removed?.text ??
    null
  return (
    <motion.div key="pair" {...arrive()} className="flex flex-col items-start gap-2">
      {ended && (
        <motion.p {...arrive()} role="status" className="text-meta text-text-muted">
          {ended}
        </motion.p>
      )}
      <PrimaryButton onClick={props.onPair}>
        {removed ? LICENCE_ACTION_LABEL['pair-again'] : 'Pair with desktop'}
      </PrimaryButton>
    </motion.div>
  )
}

/** The vault's own status, asked once the desktop offers a vault; null while unknown. */
function useVaultState(offered: boolean): VaultState | null {
  const [vault, setVault] = useState<VaultState | null>(null)
  useEffect(() => {
    if (!offered) {
      return
    }
    let live = true
    void vaultCall({ type: 'status' }).then((r) => {
      if (live) {
        setVault(r?.type === 'status' ? r.state : null)
      }
    })
    return () => {
      live = false
    }
  }, [offered])
  return vault
}

type OpenTab = (tab: Exclude<FeatureStep, 'vault'>) => void

/** What the paired desktop offers this browser: each off row with its reason and its step. */
function FeatureList(props: { features: LinkFeatures; onOpenTab?: OpenTab | undefined }) {
  const arrive = useArrive()
  const nav = useContext(PanelNavContext)
  const access = useSiteAccess()
  const vault = useVaultState(props.features.vault)
  const go = (to: FeatureStep) => (to === 'vault' ? nav?.openVault?.() : props.onOpenTab?.(to))
  const rows = featureRows(props.features, { vault, allSites: access.granted === true })
  return (
    <ul className="py-1">
      {rows.map((row, index) => {
        const step = row.step
        return (
          <motion.li
            key={row.label}
            {...arrive(index + 1)}
            className="group flex items-center justify-between gap-3 border-b border-border/70 py-2"
          >
            <span className="flex items-center gap-2 text-meta text-text-secondary transition-colors duration-300 group-hover:text-text">
              {row.on ? (
                <Check
                  size={12}
                  weight="bold"
                  className="text-primary drop-shadow-[0_0_5px_rgb(var(--og-rgb-primary)/0.7)]"
                />
              ) : (
                <Minus size={12} className="text-text-muted" />
              )}
              {row.label}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {row.note && <span className="text-label text-text-muted">{row.note}</span>}
              {step && (
                <Button
                  variant="ghost"
                  aria-label={`${step.label}: ${row.label}`}
                  onClick={() => go(step.to)}
                  className="rounded-md px-1.5 py-0.5 text-label text-primary hover:bg-primary/10"
                >
                  {step.label}
                </Button>
              )}
            </span>
          </motion.li>
        )
      })}
    </ul>
  )
}

export function DesktopSettings(props: {
  prefs: Prefs
  onPrefs: (change: Partial<Prefs>) => void
  /** Opens another Settings tab: an off row's step. */
  onOpenTab?: OpenTab
}) {
  const { state, unpair, refresh } = usePairing()
  const arrive = useArrive()
  if (!state) {
    return <Working>Checking the desktop link</Working>
  }
  return (
    <>
      <motion.div
        {...arrive()}
        className="group flex items-center gap-2.5 border-b border-border/70 py-2.5"
      >
        <Desktop
          size={18}
          className={`shrink-0 transition-[color,filter,transform] duration-500 group-hover:-translate-y-px ${
            state.paired
              ? 'text-primary drop-shadow-[0_0_8px_rgb(var(--og-rgb-primary)/0.6)]'
              : 'text-text-muted'
          }`}
        />
        <div className="min-w-0 flex-1">
          <div className="text-h3 text-text-secondary">{state.desktopName}</div>
          <TextMorph as="div" className="text-meta text-text-muted">
            {state.paired ? `Paired as "${state.deviceName}"` : 'Not paired'}
          </TextMorph>
        </div>
        {(state.paired || state.pairing === 'waiting') && (
          <Pill tone={state.paired ? 'on' : 'busy'} label={state.paired ? 'Paired' : 'Waiting'} />
        )}
        {state.paired && (
          <IconButton label="Unpair this browser" onClick={() => void unpair()}>
            <LinkBreak size={16} />
          </IconButton>
        )}
      </motion.div>
      {(!state.paired || !state.features?.pro) && (
        <div className="py-3">
          <PairingCard onPaired={() => void refresh()} />
        </div>
      )}
      {state.paired && state.features && (
        <FeatureList features={state.features} onOpenTab={props.onOpenTab} />
      )}
      <p className="pt-2 text-meta text-text-muted">
        Paired requests are encrypted between this browser and Off Grid AI Desktop. This browser
        does not count toward your synced device limit.
      </p>
    </>
  )
}
