// The composer: ChatGPT's rounded box. Input on top; underneath, a + menu for context and
// tools, chips for what is attached, then the primary action on the right.
//
// Presentational only: it owns no state beyond whether its menu is open. Everything else is
// driven by props, so the behaviour stays testable in chat-state.ts and the shared modules.
//
// A translucent layer over the living background: focus lifts and lights the box, a staged
// screenshot springs in and out, mode chips pop in, and Send and Stop turn into each other.

import { useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowUp, Camera, Plus, Stop, X } from '@phosphor-icons/react'
import { Menu, type MenuItem } from './Menu'
import { keyAction, takesSuggestion, type KeyAction } from './composer-keys'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { AutoHeight } from '@offgrid/operator-ui/operator/presence'
import { SWAP } from './chat-motion'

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
  /** Desktop confirms vision for its active model. */
  readonly canAttachImage: boolean
  readonly pendingImage: string | null
  readonly onAttachImage: () => void
  /** Shown in place of "Attach screenshot" when the model cannot take one: why, and the step. */
  readonly attachUnavailable?: MenuItem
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

/** "Attach screenshot": it works, or the model cannot see pictures and the entry says what it needs. */
function attachItems(props: ComposerProps): MenuItem[] {
  const icon = <Camera size={16} />
  if (props.canAttachImage) {
    return [{ label: 'Attach screenshot', icon, onSelect: props.onAttachImage }]
  }
  return props.attachUnavailable ? [{ ...props.attachUnavailable, icon }] : []
}

export function Composer(props: ComposerProps) {
  const [menuOpen, setMenuOpen] = useState(false)

  const items: MenuItem[] = [...attachItems(props), ...(props.menuItems ?? [])]

  return (
    <footer className="relative px-2.5 pb-2.5 pt-1">
      {menuOpen && <Menu items={items} onClose={() => setMenuOpen(false)} placement="above" />}
      {props.above}
      <div
        data-loading={props.busy || undefined}
        className="rounded-md border border-border-light bg-surface/75 px-2 pb-1.5 pt-2 backdrop-blur-md transition-[border-color,translate,background-color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] focus-within:-translate-y-px focus-within:border-primary/40 focus-within:bg-surface/90"
      >
        {/* The box springs to its new height as the draft grows or a screenshot comes and goes. */}
        <AutoHeight>
          <AnimatePresence initial={false}>
            {props.pendingImage && (
              <motion.div
                key="screenshot"
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                transition={{ type: 'spring', bounce: 0.2, duration: 0.45 }}
                className="origin-bottom-left"
              >
                <div className="group relative mb-2 ml-1 inline-block">
                  <img
                    src={props.pendingImage}
                    alt="Screenshot to send"
                    className="h-14 rounded-md border border-border-light object-cover transition-[scale] duration-300 group-hover:scale-[1.03]"
                  />
                  <Button
                    size="icon"
                    aria-label="Remove screenshot"
                    title="Remove screenshot"
                    onClick={props.onRemoveImage}
                    className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-text text-background transition-[scale] duration-300 hover:scale-110 active:scale-90"
                  >
                    <X size={10} weight="bold" />
                  </Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <textarea
            aria-label="Message"
            rows={1}
            value={props.draft}
            onChange={(e) => props.onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              const pressed = {
                key: e.key,
                shift: e.shiftKey,
                composing: e.nativeEvent.isComposing
              }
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
            {/* One button that turns from Send into Stop and back, its icon spinning through. */}
            <IconButton
              label={props.busy ? 'Stop' : 'Send'}
              variant="solid"
              onClick={props.busy ? props.onCancel : props.onSubmit}
              disabled={!props.busy && !props.canSend}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={props.busy ? 'stop' : 'send'} className="grid" {...SWAP}>
                  {props.busy ? (
                    <Stop size={14} weight="fill" />
                  ) : (
                    <ArrowUp size={16} weight="bold" />
                  )}
                </motion.span>
              </AnimatePresence>
            </IconButton>
          </div>
        </AutoHeight>
      </div>
    </footer>
  )
}

/** A mode chip; it pops in beside its neighbours, which make room for it. */
export function Chip(props: { label: string; icon: ReactNode; onRemove: () => void }) {
  return (
    <motion.span
      layout
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', bounce: 0.25, duration: 0.45 }}
      className="flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pl-2 pr-1 text-label text-primary"
    >
      {props.icon}
      {props.label}
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Remove ${props.label}`}
        title={`Remove ${props.label}`}
        onClick={props.onRemove}
        className="grid h-4 w-4 place-items-center rounded-full text-text-muted transition-[scale,color] duration-300 hover:scale-110 hover:text-text active:scale-90"
      >
        <X size={9} weight="bold" />
      </Button>
    </motion.span>
  )
}
