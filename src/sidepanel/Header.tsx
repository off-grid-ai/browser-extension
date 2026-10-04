// The panel header: history, the model picker, new chat, gateway status.
//
// Laid out the way ChatGPT's extension does it — history on the left, the model as the title,
// new chat on the right — so the surface is familiar the moment it opens. Presentational only.

import { ClockCounterClockwise, GearSix, Key, NotePencil, X } from '@phosphor-icons/react'
import { closePanel } from './closePanel'
import { GatewayBadge, type GatewayState } from '@/ui/GatewayBadge'
import { IconButton } from './IconButton'
import { ModelMenu, type ModelMenuProps } from './ModelMenu'

export interface HeaderProps {
  readonly gateway: GatewayState
  /** The model picker, or null before the gateway has answered. */
  readonly model: ModelMenuProps | null
  readonly onOpenHistory: () => void
  readonly onNewChat: () => void
  readonly canStartNew: boolean
  readonly onOpenSettings: () => void
  readonly onOpenVault: () => void
}

export function Header(props: HeaderProps) {
  return (
    <header className="flex items-center gap-1 border-b border-border px-2 py-2">
      <IconButton label="Chat history" onClick={props.onOpenHistory}>
        <ClockCounterClockwise size={18} />
      </IconButton>

      <div className="flex min-w-0 flex-1 items-center gap-2">
        {props.model ? (
          <ModelMenu {...props.model} />
        ) : (
          <span className="px-1.5 text-h3 font-light text-text">Off Grid AI</span>
        )}
        <GatewayBadge state={props.gateway} />
      </div>

      <IconButton label="Vault" onClick={props.onOpenVault}>
        <Key size={18} />
      </IconButton>
      <IconButton label="Settings" onClick={props.onOpenSettings}>
        <GearSix size={18} />
      </IconButton>
      {props.canStartNew && (
        <IconButton label="New chat" onClick={props.onNewChat}>
          <NotePencil size={18} />
        </IconButton>
      )}
      <IconButton label="Close" onClick={closePanel}>
        <X size={18} />
      </IconButton>
    </header>
  )
}
