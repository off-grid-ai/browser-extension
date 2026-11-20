// Why the vault is not open yet, and the one thing to do about it, done from here. The words
// and the step for each state are shared/vault/gate.ts, the same as the in-field menu's.

import { ArrowClockwise, ArrowSquareOut, LockSimple } from '@phosphor-icons/react'
import { GATE_STEP_LABEL, gateNotice, waitsForDesktop, type VaultGate } from '@shared/vault/gate'
import { motion } from 'motion/react'
import { Button } from '../Button'
import { DesktopAppActions } from '../DesktopAppActions'
import { PairingCard } from '../DesktopPairing'
import { StatusLine, useArrive } from '../alive-controls'
import { openDesktopApp } from '../openDesktopApp'

const STEP =
  'group flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-meta text-background transition-shadow duration-300 hover:shadow-[0_0_22px_-6px_rgb(var(--og-rgb-primary)/0.95)] disabled:opacity-60'

export function VaultGateNotice(props: {
  readonly gate: VaultGate
  /** Desktop was asked to show its vault window; the screen follows it there. */
  readonly waiting: boolean
  /** What the last step led to, when it did not open the vault. */
  readonly notice: string | null
  readonly onPaired: () => void
  /** Ask Desktop to show its vault window (to unlock or set up), then wait for it to open. */
  readonly onShowVault: () => void
  readonly onRetry: () => void
}) {
  const arrive = useArrive()
  const notice = gateNotice(props.gate)
  if (!notice) {
    return null
  }
  const { step } = notice
  const run = (): void => {
    if (waitsForDesktop(step)) {
      props.onShowVault()
    } else if (step === 'open-desktop') {
      openDesktopApp()
    } else {
      props.onRetry()
    }
  }
  return (
    <motion.div key={props.gate} {...arrive()} className="flex flex-col items-start gap-2 p-3">
      <p className="text-meta text-text-secondary">{notice.text}</p>
      {step === 'pair' && <PairingCard onPaired={props.onPaired} />}
      {/* Too old for the vault: Open, and Get for the latest version. */}
      {props.gate === 'vault_unavailable' && <DesktopAppActions have />}
      {step !== 'pair' && props.gate !== 'vault_unavailable' && (
        <Button
          onClick={run}
          loading={props.waiting && waitsForDesktop(step)}
          loadingLabel={GATE_STEP_LABEL[step]}
          className={STEP}
        >
          {step === 'unlock' && <LockSimple size={12} aria-hidden="true" />}
          {step === 'retry' && <ArrowClockwise size={12} aria-hidden="true" />}
          {(step === 'open-desktop' || step === 'open-vault') && (
            <ArrowSquareOut size={12} aria-hidden="true" />
          )}
          {GATE_STEP_LABEL[step]}
        </Button>
      )}
      <StatusLine text={props.notice} className="text-meta text-text-secondary" />
    </motion.div>
  )
}
