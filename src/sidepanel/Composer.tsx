// The composer: ChatGPT's rounded box. Input on top; underneath, a + menu for context and
// tools, chips for what is attached, then the primary action on the right.
//
// Presentational only: it owns no state beyond whether its menu is open. Everything else is
// driven by props, so the behaviour stays testable in chat-state.ts and the shared modules.

import { useState, type ReactNode } from 'react'
import { ArrowUp, Camera, Plus, Stop, X } from '@phosphor-icons/react'
import { Menu, type MenuItem } from './Menu'
import { keyAction, takesSuggestion, type KeyAction } from './composer-keys'
import { IconButton } from './IconButton'

export interface ComposerProps {
  readonly draft: string
  readonly onDraftChange: (value: string) => void
  readonly onSubmit: () => void
  /** Enter while a reply runs (composer-keys.ts): the draft waits for it to end. */
  readonly onQueue?: () => void
  /** Cmd/Ctrl+Enter while a reply runs: it stops and the draft goes now. */
  readonly onSendNow?: () => void
  /** Above the box: the queued messages. */
  readonly above?: ReactNode
  readonly busy: boolean
  readonly onCancel: () => void
  readonly canSend: boolean
  /** Permissive by design — see mayAcceptImages in shared/gateway/client.ts. */
  readonly canAttachImage: boolean
  readonly pendingImage: string | null
  readonly onAttachImage: () => void
  readonly onRemoveImage: () => void
  readonly placeholder?: string
  /** A next step to offer: shown as the placeholder, taken with Tab into an empty box. */
  readonly suggestion?: string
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
    ...(props.canAttachImage
      ? [{ label: 'Attach screenshot', icon: <Camera size={16} />, onSelect: props.onAttachImage }]
      : []),
    ...(props.menuItems ?? [])
  ]

  return (
    <footer className="relative px-2.5 pb-2.5 pt-1">
      {menuOpen && <Menu items={items} onClose={() => setMenuOpen(false)} placement="above" />}
      {props.above}
      <div className="rounded-md border border-border-light bg-surface px-2 pb-1.5 pt-2 focus-within:border-text-muted">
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
            const pressed = { key: e.key, shift: e.shiftKey, composing: e.nativeEvent.isComposing }
            if (takesSuggestion(pressed, props.draft, props.suggestion)) {
              e.preventDefault()
              props.onDraftChange(props.suggestion ?? '')
              return
            }
            const action = keyAction(
              {
                key: e.key,
                shift: e.shiftKey,
                mod: e.metaKey || e.ctrlKey,
                composing: e.nativeEvent.isComposing
              },
              { enterToSend: props.enterToSend !== false, busy: props.busy }
            )
            const run: Record<KeyAction, (() => void) | undefined> = {
              none: undefined,
              send: props.onSubmit,
              queue: props.onQueue,
              sendNow: props.onSendNow
            }
            const handler = run[action]
            if (handler) {
              e.preventDefault()
              handler()
            }
          }}
          placeholder={
            props.suggestion && !props.busy
              ? `${props.suggestion} (Tab)`
              : (props.placeholder ?? 'Ask anything')
          }
          className="field-sizing-content max-h-40 min-h-6 w-full resize-none bg-transparent px-1 text-h3 leading-relaxed text-text placeholder:text-text-muted focus:outline-none"
        />
        <div className="mt-1 flex items-center gap-1">
          <IconButton label="Add" active={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
            <Plus size={18} />
          </IconButton>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">{props.chips}</div>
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
