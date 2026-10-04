// The composer: ChatGPT's rounded box. Input on top; underneath, a + menu for context and
// tools, chips for what is attached, then the primary action on the right.
//
// Presentational only: it owns no state beyond whether its menu is open. Everything else is
// driven by props, so the behaviour stays testable in chat-state.ts and the shared modules.

import { useState, type ReactNode } from 'react'
import { ArrowUp, Browser, Camera, Plus, Stop, X } from '@phosphor-icons/react'
import { Menu, type MenuItem } from './Menu'
import { IconButton } from './IconButton'

export interface ComposerProps {
  readonly draft: string
  readonly onDraftChange: (value: string) => void
  readonly onSubmit: () => void
  readonly busy: boolean
  readonly onCancel: () => void
  readonly canSend: boolean
  readonly usePage: boolean
  readonly onUsePageChange: (value: boolean) => void
  /** Permissive by design — see mayAcceptImages in shared/gateway/client.ts. */
  readonly canAttachImage: boolean
  readonly pendingImage: string | null
  readonly onAttachImage: () => void
  readonly onRemoveImage: () => void
  readonly placeholder?: string
  /** True: Enter sends, Shift+Enter newlines. False: Ctrl/Cmd+Enter sends. */
  readonly enterToSend?: boolean
  /** Extra + menu entries (image generation, agent mode), supplied by the panel. */
  readonly menuItems?: readonly MenuItem[]
  /** Chips for active modes, rendered beside the context chips. */
  readonly chips?: ReactNode
  /** Controls left of the primary action (the mic). */
  readonly trailing?: ReactNode
}

export type { MenuItem } from './Menu'

export function Composer(props: ComposerProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  const items: MenuItem[] = [
    {
      label: 'Use page',
      icon: <Browser size={16} />,
      checked: props.usePage,
      onSelect: () => props.onUsePageChange(!props.usePage)
    },
    ...(props.canAttachImage
      ? [{ label: 'Attach screenshot', icon: <Camera size={16} />, onSelect: props.onAttachImage }]
      : []),
    ...(props.menuItems ?? [])
  ]

  return (
    <footer className="relative px-2.5 pb-2.5 pt-1">
      {menuOpen && <Menu items={items} onClose={() => setMenuOpen(false)} placement="above" />}
      <div className="rounded-2xl border border-border-light bg-surface px-2 pb-1.5 pt-2 focus-within:border-text-disabled">
        {props.pendingImage && (
          <div className="relative mb-2 ml-1 inline-block">
            <img
              src={props.pendingImage}
              alt="Screenshot to send"
              className="h-14 rounded-md border border-border-light object-cover"
            />
            <button
              type="button"
              aria-label="Remove screenshot"
              onClick={props.onRemoveImage}
              className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-text text-background"
            >
              <X size={10} weight="bold" />
            </button>
          </div>
        )}
        <textarea
          aria-label="Message"
          rows={1}
          value={props.draft}
          onChange={(e) => props.onDraftChange(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter newlines — the convention every chat surface uses.
            const chord = props.enterToSend === false ? e.metaKey || e.ctrlKey : !e.shiftKey
            if (e.key === 'Enter' && chord && !e.nativeEvent.isComposing) {
              e.preventDefault()
              props.onSubmit()
            }
          }}
          placeholder={props.placeholder ?? 'Ask anything'}
          className="field-sizing-content max-h-40 min-h-6 w-full resize-none bg-transparent px-1 text-h3 leading-relaxed text-text placeholder:text-text-muted focus:outline-none"
        />
        <div className="mt-1 flex items-center gap-1">
          <IconButton label="Add" active={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
            <Plus size={18} />
          </IconButton>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {props.usePage && (
              <Chip
                label="Page"
                icon={<Browser size={12} />}
                onRemove={() => props.onUsePageChange(false)}
              />
            )}
            {props.chips}
          </div>
          {props.trailing}
          {props.busy ? (
            <IconButton label="Stop" variant="solid" onClick={props.onCancel}>
              <Stop size={14} weight="fill" />
            </IconButton>
          ) : (
            <IconButton
              label="Send"
              variant="solid"
              onClick={props.onSubmit}
              disabled={!props.canSend}
            >
              <ArrowUp size={16} weight="bold" />
            </IconButton>
          )}
        </div>
      </div>
    </footer>
  )
}

export function Chip(props: { label: string; icon: ReactNode; onRemove: () => void }) {
  return (
    <span className="flex items-center gap-1 rounded-full bg-surface-light py-0.5 pl-2 pr-1 text-label uppercase tracking-wider text-primary">
      {props.icon}
      {props.label}
      <button
        type="button"
        aria-label={`Remove ${props.label}`}
        onClick={props.onRemove}
        className="grid h-4 w-4 place-items-center rounded-full text-text-muted hover:text-text"
      >
        <X size={9} weight="bold" />
      </button>
    </span>
  )
}
