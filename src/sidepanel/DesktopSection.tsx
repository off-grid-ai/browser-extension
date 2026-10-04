// The frame every desktop-backed Settings tab shares: loading, "pair first", and the
// desktop's refusal, so each tab only lays out its own rows.

import type { ReactNode } from 'react'
import { Spinner } from './ui'

export function DesktopSection<T>(props: {
  readonly value: T | null | undefined
  readonly error: string | null
  /** What the tab changes, for the "pair first" line: "task settings". */
  readonly what: string
  readonly children: (value: T) => ReactNode
}) {
  if (props.value === undefined) {
    return (
      <p className="flex items-center gap-2 pt-4 text-meta text-text-muted">
        <Spinner /> Reading Off Grid AI Desktop
      </p>
    )
  }
  if (props.value === null) {
    return (
      <p className="pt-4 text-meta leading-relaxed text-text-muted">
        Pair with Off Grid AI Desktop in Settings &gt; Desktop to change its {props.what} here. They
        are the desktop&apos;s own settings, so a change here shows there too.
      </p>
    )
  }
  return (
    <>
      {props.children(props.value)}
      {props.error && (
        <p role="status" className="pt-2 text-meta text-text-secondary">
          {props.error}
        </p>
      )}
    </>
  )
}
