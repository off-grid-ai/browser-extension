// The vault's offer on a Web Use task waiting for the user at a sign-up form. One click
// generates a password in Desktop's vault, fills the form's new-password fields and saves the
// login. The click is the approval the vault's fill gate requires; the model driving the tab
// never sees the password. A locked vault offers Unlock first, in the same place. Hidden when
// the tab has no form that makes a new password.

import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Key, LockOpen } from '@phosphor-icons/react'
import type { FillResult, SiteInfo } from '@shared/messaging/contracts'
import { isNewLoginForm } from '@shared/autofill/fields'
import { vaultGate, type VaultGate } from '@shared/vault/gate'
import { waitForUnlock } from '@shared/vault/wait-unlock'
import { rpc } from '../rpc'
import { vaultCall } from './useVault'

const BUTTON =
  'inline-flex w-fit items-center gap-1 rounded-md border border-primary px-2 py-0.5 text-meta text-text hover:bg-primary/[0.06] disabled:opacity-60'

const gateNow = async (): Promise<VaultGate> => vaultGate(await vaultCall({ type: 'status' }))

export function VaultFillOffer() {
  const [offered, setOffered] = useState(false)
  const [gate, setGate] = useState<VaultGate | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const mounted = useRef(true)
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
    setNotice('Unlock the vault in the Off Grid AI Desktop window.')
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
    setNotice(opened ? null : 'The vault is still locked.')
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
    <div className="flex flex-col gap-1">
      {gate === 'locked' ? (
        <button
          type="button"
          data-testid="task-vault-unlock"
          disabled={busy}
          onClick={() => void unlock()}
          className={BUTTON}
        >
          <LockOpen size={12} aria-hidden="true" /> Unlock vault
        </button>
      ) : (
        <button
          type="button"
          data-testid="task-vault-fill"
          disabled={busy}
          onClick={(e) => void fill(e)}
          className={BUTTON}
        >
          <Key size={12} aria-hidden="true" /> Fill password from vault
        </button>
      )}
      {notice && (
        <p role="status" className="text-meta text-text-secondary">
          {notice}
        </p>
      )}
    </div>
  )
}
