// The vault's offer on a Web Use task waiting for the user at a sign-up form. One click
// generates a password in Desktop's vault, fills the form's new-password fields and saves the
// login. The click is the approval the vault's fill gate requires; the model driving the tab
// never sees the password. A locked vault offers Unlock first, in the same place. Hidden when
// the tab has no form that makes a new password.

import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Key, LockOpen } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import type { FillResult, SiteInfo } from '@shared/messaging/contracts'
import { isNewLoginForm } from '@shared/autofill/fields'
import { vaultGate, type VaultGate } from '@shared/vault/gate'
import { waitForUnlock } from '@shared/vault/wait-unlock'
import { STILL_LOCKED_COPY, UNLOCK_IN_DESKTOP_COPY } from '@shared/vault/copy'
import { rpc } from '../rpc'
import { vaultCall } from './useVault'
import { StatusLine, TAP, useArrive } from '../alive-controls'

const BUTTON =
  'group inline-flex w-fit items-center gap-1 rounded-md border border-primary px-2 py-0.5 text-meta text-text transition-[background-color,box-shadow,opacity] duration-300 enabled:hover:bg-primary/[0.06] enabled:hover:shadow-[0_0_16px_-6px_rgb(var(--og-rgb-primary)/0.85)] disabled:opacity-60'
const ICON = 'transition-transform duration-300 group-enabled:group-hover:-rotate-12'

const gateNow = async (): Promise<VaultGate> => vaultGate(await vaultCall({ type: 'status' }))

export function VaultFillOffer() {
  const [offered, setOffered] = useState(false)
  const [gate, setGate] = useState<VaultGate | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const mounted = useRef(true)
  const arrive = useArrive()
  useEffect(() => {
    mounted.current = true
    void rpc<SiteInfo>({ type: 'vault.site' }).then((site) => {
      if (mounted.current) {
        setOffered(Boolean(site?.forms.some(isNewLoginForm)))
      }
    })
    void gateNow().then((g) => {
      if (mounted.current) {
        setGate(g)
      }
    })
    return () => {
      mounted.current = false
    }
  }, [])
  // No vault to use here (no Pro, Desktop not running): the hand-off shows only Continue.
  if (!offered || (gate !== 'locked' && gate !== 'unlocked')) {
    return null
  }

  // The master password is typed in Desktop's own window; follow it there until it unlocks.
  const unlock = async () => {
    setBusy(true)
    setNotice(UNLOCK_IN_DESKTOP_COPY)
    await vaultCall({ type: 'requestUnlock' })
    const opened = await waitForUnlock({
      gate: gateNow,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      stopped: () => !mounted.current,
      now: Date.now
    })
    if (!mounted.current) {
      return
    }
    setBusy(false)
    setGate(await gateNow())
    setNotice(opened ? null : STILL_LOCKED_COPY)
  }

  const fill = async (e: MouseEvent) => {
    setBusy(true)
    const r = await rpc<FillResult>({ type: 'vault.fillNewLogin', isTrusted: e.isTrusted })
    if (!mounted.current) {
      return
    }
    setBusy(false)
    setNotice(
      r?.ok
        ? 'Filled a new password from your vault and saved the login. Do any other step the page needs, then press Continue.'
        : (r?.reason ?? 'Not filled.')
    )
    if (!r?.ok) {
      setGate(await gateNow())
    }
  }

  return (
    <motion.div {...arrive()} aria-busy={busy || undefined} className="flex flex-col gap-1">
      {gate === 'locked' ? (
        <motion.button
          type="button"
          data-testid="task-vault-unlock"
          disabled={busy}
          {...(busy ? {} : { whileTap: TAP })}
          onClick={() => void unlock()}
          className={BUTTON}
        >
          <LockOpen size={12} aria-hidden="true" className={ICON} /> Unlock vault
        </motion.button>
      ) : (
        <motion.button
          type="button"
          data-testid="task-vault-fill"
          disabled={busy}
          {...(busy ? {} : { whileTap: TAP })}
          onClick={(e) => void fill(e)}
          className={BUTTON}
        >
          <Key size={12} aria-hidden="true" className={ICON} /> Fill password from vault
        </motion.button>
      )}
      <StatusLine text={notice} className="text-meta text-text-secondary" />
    </motion.div>
  )
}
