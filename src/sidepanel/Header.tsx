// The panel header: history, the model picker, new chat, gateway status.
//
// Laid out the way ChatGPT's extension does it — history on the left, the model as the title,
// new chat on the right — so the surface is familiar the moment it opens. Presentational only.

import { ClockCounterClockwise, GearSix, Key, NotePencil, X } from '@phosphor-icons/react'
import { closePanel } from './closePanel'
import type { Model } from '@shared/messaging/contracts'
import { GatewayBadge, type GatewayState } from '@/ui/GatewayBadge'
import { IconButton } from './IconButton'

export interface HeaderProps {
  readonly gateway: GatewayState
  readonly models: readonly Model[]
  readonly modelId: string
  readonly onModelChange: (id: string) => void
  readonly label: (model: Model) => string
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
        {props.models.length > 0 ? (
          <select
            aria-label="Model"
            value={props.modelId}
            onChange={(e) => props.onModelChange(e.target.value)}
            className="min-w-0 max-w-full truncate rounded-md border border-transparent bg-transparent px-1.5 py-1 text-h3 text-text hover:border-border-light focus:border-border-light focus:outline-none"
          >
            {props.models.map((m) => (
              <option key={m.id} value={m.id}>
                {props.label(m)}
              </option>
            ))}
          </select>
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
