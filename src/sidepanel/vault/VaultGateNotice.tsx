// Why the vault is not open yet, and the one thing to do about it.

import type { VaultGate } from '@shared/vault/gate'
import { motion } from 'motion/react'
import { PairingCard } from '../DesktopPairing'
import { useArrive } from '../alive-controls'

const COPY: Partial<Record<VaultGate, string>> = {
  not_paired:
    'Your vault lives in Off Grid AI Desktop. Pair this browser to use it here; nothing is stored in the browser.',
  unreachable:
    'Your vault lives in Off Grid AI Desktop. Pair this browser to use it here; nothing is stored in the browser.',
  desktop_unavailable:
    'Your vault lives in Off Grid AI Desktop. Open it on this computer to use it here.',
  pro_required:
    'The vault is part of Off Grid AI Pro. Upgrade in Off Grid AI Desktop and it opens here too, with autofill and the password generator.',
  vault_unavailable:
    'This version of Off Grid AI Desktop cannot open the vault for the browser yet. Update it to the latest version, restart it, and the vault opens here.',
  not_initialized: 'Set up your vault in Off Grid AI Desktop first. It then opens here.'
}

export function VaultGateNotice(props: { gate: VaultGate; onPaired: () => void }) {
  const arrive = useArrive()
  const copy = COPY[props.gate]
  if (!copy) {
    return null
  }
  const canPair = props.gate === 'not_paired' || props.gate === 'unreachable'
  return (
    <motion.div key={props.gate} {...arrive()} className="flex flex-col items-start gap-2 p-3">
      <p className="text-meta text-text-secondary">{copy}</p>
      {canPair && <PairingCard onPaired={props.onPaired} />}
    </motion.div>
  )
}
