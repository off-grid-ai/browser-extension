// The panel's one dropdown menu: the composer's "+" menu and each message's "..." menu.
// A full-screen invisible button behind it closes it on any outside click.

import type { ReactNode } from 'react'

export interface MenuItem {
  readonly label: string
  readonly icon: ReactNode
  readonly onSelect: () => void
  readonly checked?: boolean
  /** Shown under the label; with `unavailable`, says what to install or change. */
  readonly hint?: string
  /** Offered but not usable yet: selecting it runs onSelect (e.g. open Models) instead. */
  readonly unavailable?: boolean
  readonly disabled?: boolean
}

const PLACEMENT = {
  /** Above the composer, from its left edge. */
  above: 'bottom-full left-3 mb-1 min-w-[200px]',
  /** Under a message's "..." button, from its left edge. */
  below: 'top-full left-0 mt-1 min-w-[160px]',
  /** Over it, when there is no room below (the last message). */
  up: 'bottom-full left-0 mb-1 min-w-[160px]',
  /** From its right edge, for the user's own right-aligned messages. */
  belowEnd: 'top-full right-0 mt-1 min-w-[160px]',
  upEnd: 'bottom-full right-0 mb-1 min-w-[160px]'
} as const

export function Menu(props: {
  readonly items: readonly MenuItem[]
  readonly onClose: () => void
  readonly placement: keyof typeof PLACEMENT
  readonly label?: string
}) {
  return (
    <>
      <button
        type="button"
        aria-label="Close menu"
        tabIndex={-1}
        className="fixed inset-0 z-10 cursor-default"
        onClick={props.onClose}
      />
      <ul
        role="menu"
        aria-label={props.label}
        className={`absolute z-20 rounded-md border border-border-light bg-surface p-1 ${PLACEMENT[props.placement]}`}
      >
        {props.items.map((item) => (
          <li key={item.label}>
            <button
              type="button"
              role={
                item.checked === undefined || item.unavailable ? 'menuitem' : 'menuitemcheckbox'
              }
              aria-checked={item.unavailable ? undefined : item.checked}
              disabled={item.disabled}
              onClick={() => {
                item.onSelect()
                props.onClose()
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-h3 text-text-secondary hover:bg-surface-light hover:text-text disabled:opacity-40"
            >
              <span className={item.unavailable ? 'text-text-disabled' : 'text-text-muted'}>
                {item.icon}
              </span>
              <span className="flex flex-1 flex-col">
                <span className={item.unavailable ? 'text-text-muted' : ''}>{item.label}</span>
                {item.hint && <span className="text-meta text-text-muted">{item.hint}</span>}
              </span>
              {item.checked && <span className="text-primary">On</span>}
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
