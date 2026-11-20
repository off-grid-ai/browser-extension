// The panel header: history, the model picker, vault, settings, new chat, close.
//
// Laid out the way ChatGPT's extension does it — history on the left, the model as the title,
// new chat on the right — so the surface is familiar the moment it opens. Presentational only.
//
// A frosted layer over the living background that lifts off the transcript once the transcript
// scrolls under it. The frost is its own layer: a backdrop filter on the header itself would
// trap the model menu's full-panel scrim.

import { ClockCounterClockwise, NotePencil } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import { StatePill, type StateTone } from '@offgrid/operator-ui/operator/presence'
import type { GatewayState } from './useGateway'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { ModelMenu, type ModelMenuProps } from './ModelMenu'
import { PanelNav } from './PanelNav'
import { SWAP } from './chat-motion'

export interface HeaderProps {
  /** The model picker, or null before the gateway has answered. */
  readonly model: ModelMenuProps | null
  readonly onOpenHistory: () => void
  readonly onNewChat: () => void
  readonly canStartNew: boolean
  /** The transcript has scrolled under the header. */
  readonly raised?: boolean
  /** The desktop link, shown beside the brand until a model is named. */
  readonly connection?: GatewayState
  /** Opens Models: with the desktop up and no model named, the pill is the way there. */
  readonly onChooseModel?: () => void
}

const CONNECTION: Record<GatewayState, { tone: StateTone; label: string }> = {
  checking: { tone: 'busy', label: 'Connecting' },
  down: { tone: 'warn', label: 'Offline' },
  up: { tone: 'off', label: 'No model' }
}

/** The library pill in the panel's own ink (its dots for off and busy use the panel tokens). */
const PILL =
  'border-border-light bg-surface/60 text-text-secondary data-[tone=busy]:[&>span:first-child]:bg-text-muted data-[tone=off]:[&>span:first-child]:bg-text-disabled'

export function Header(props: HeaderProps) {
  return (
    <header className="relative z-10 isolate flex items-center gap-1 px-2 py-2">
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 -z-10 border-b backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-300 ${
          props.raised
            ? 'border-border-light bg-background/70 shadow-[0_10px_24px_-18px_rgb(0_0_0/0.7)]'
            : 'border-border bg-background/40'
        }`}
      />
      <IconButton label="Chat history" onClick={props.onOpenHistory}>
        <ClockCounterClockwise size={18} />
      </IconButton>

      <div className="flex min-w-0 flex-1 items-center gap-2">
        {/* The brand holds the place until the desktop names its model, which fades in. */}
        {props.model ? (
          <div key="model" className="og-fade min-w-0">
            <ModelMenu {...props.model} />
          </div>
        ) : (
          <span key="brand" className="og-fade flex min-w-0 items-center gap-2">
            <span className="px-1.5 text-h3 font-light text-text">Off Grid AI</span>
            {props.connection === 'up' && props.onChooseModel ? (
              <Button
                onClick={props.onChooseModel}
                aria-label="No model. Choose a model"
                className="rounded-full transition-shadow duration-300 hover:shadow-[0_0_16px_-6px_rgb(var(--og-rgb-primary)/0.8)]"
              >
                <StatePill tone="off" label={CONNECTION.up.label} className={PILL} />
              </Button>
            ) : (
              props.connection && (
                <StatePill
                  tone={CONNECTION[props.connection].tone}
                  label={CONNECTION[props.connection].label}
                  className={PILL}
                />
              )
            )}
          </span>
        )}
      </div>

      <AnimatePresence initial={false}>
        {props.canStartNew && (
          <motion.span key="new" className="grid" {...SWAP}>
            <IconButton label="New chat" onClick={props.onNewChat}>
              <NotePencil size={18} />
            </IconButton>
          </motion.span>
        )}
      </AnimatePresence>
      <PanelNav />
    </header>
  )
}
