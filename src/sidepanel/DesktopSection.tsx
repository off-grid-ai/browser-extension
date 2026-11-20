// The frame every desktop-backed Settings tab shares: loading, "pair first", and the
// desktop's refusal, so each tab only lays out its own rows.

import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { StatusLine, useArrive } from './alive-controls'
import { RowsSkeleton, Working } from './alive-states'
import { DesktopAppActions } from './DesktopAppActions'
import { PairingCard, usePairing } from './DesktopPairing'

export function DesktopSection<T>(props: {
  readonly value: T | null | undefined
  readonly error: string | null
  /** What the tab changes, for the "pair first" line: "task settings". */
  readonly what: string
  readonly children: (value: T) => ReactNode
}) {
  if (props.value === undefined) {
    // Shaped like the rows on their way, so the tab settles rather than jumps when they land.
    return (
      <div aria-busy="true">
        <Working>Reading Off Grid AI Desktop</Working>
        <RowsSkeleton />
      </div>
    )
  }
  if (props.value === null) {
    return <NoAnswer what={props.what} />
  }
  return (
    <>
      {props.children(props.value)}
      <StatusLine text={props.error} />
    </>
  )
}

/**
 * The desktop gave no settings. Why depends on the link: not paired (pair here), or paired with
 * the desktop away (open it; the tab re-reads by itself and fills in).
 */
function NoAnswer(props: { readonly what: string }) {
  const arrive = useArrive()
  const { state } = usePairing()
  if (!state) {
    return <Working>Checking the desktop link</Working>
  }
  if (!state.paired) {
    return (
      <motion.div {...arrive()} className="flex flex-col items-start gap-2 pt-3">
        <p className="text-meta text-text-muted">
          Pair this browser with Off Grid AI Desktop to change its {props.what} here.
        </p>
        <PairingCard />
      </motion.div>
    )
  }
  return (
    <motion.div {...arrive()} role="status" className="flex flex-col items-start gap-2 pt-3">
      <p className="text-meta text-text-muted">
        Off Grid AI Desktop is not running. Open it and its {props.what} show here.
      </p>
      <DesktopAppActions have />
    </motion.div>
  )
}
