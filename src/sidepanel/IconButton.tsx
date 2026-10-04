// The one icon-only button. Every icon control in the panel uses it, so hit area, focus ring
// and the accessible name are decided once (CLAUDE.md "Reuse before building").

import type { ReactNode } from 'react'

export interface IconButtonProps {
  /** Accessible name and tooltip. Required: an icon alone is not a label. */
  readonly label: string
  readonly onClick: () => void
  readonly children: ReactNode
  readonly disabled?: boolean
  readonly active?: boolean
  readonly variant?: 'ghost' | 'solid'
}

export function IconButton(props: IconButtonProps) {
  const tone =
    props.variant === 'solid'
      ? 'bg-text text-background hover:bg-text-secondary disabled:bg-surface-hover disabled:text-text-disabled'
      : props.active
        ? 'text-primary bg-surface-light'
        : 'text-text-muted hover:bg-surface-light hover:text-text disabled:text-text-disabled disabled:hover:bg-transparent'
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.active}
      onClick={props.onClick}
      disabled={props.disabled}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary active:scale-95 ${tone}`}
    >
      {props.children}
    </button>
  )
}
