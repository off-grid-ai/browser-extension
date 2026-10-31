// The frame every desktop-backed Settings tab shares: loading, "pair first", and the
// desktop's refusal, so each tab only lays out its own rows.

import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { StatusLine, useArrive } from './alive-controls'
import { RowsSkeleton, Working } from './alive-states'

export function DesktopSection<T>(props: {
  readonly value: T | null | undefined
  readonly error: string | null
  /** What the tab changes, for the "pair first" line: "task settings". */
  readonly what: string
  readonly children: (value: T) => ReactNode
}) {
  const arrive = useArrive()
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
    return (
      <motion.p {...arrive()} className="pt-3 text-meta text-text-muted">
        Pair with Off Grid AI Desktop in Settings &gt; Desktop to change its {props.what} here. They
        are the desktop&apos;s own settings, so a change here shows there too.
      </motion.p>
    )
  }
  return (
    <>
      {props.children(props.value)}
      <StatusLine text={props.error} />
    </>
  )
}
