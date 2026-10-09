// Models, Vault, Settings and Close: on every surface of the panel, so a person is never one Back
// away from them. The chat header and every secondary screen (ui.tsx Screen) render this one
// component; Panel provides where each goes through context.

import { createContext, useContext } from 'react'
import { Cube, GearSix, Key, X } from '@phosphor-icons/react'
import { closePanel } from './closePanel'
import { IconButton } from './IconButton'

export interface PanelNavTargets {
  /** The screen showing now, so its button reads as active. */
  readonly current: 'chat' | 'models' | 'settings' | 'vault'
  readonly openModels: () => void
  readonly openVault: () => void
  readonly openSettings: () => void
}

export const PanelNavContext = createContext<PanelNavTargets | null>(null)

export function PanelNav() {
  const nav = useContext(PanelNavContext)
  return (
    <>
      {nav && (
        <>
          <IconButton label="Models" active={nav.current === 'models'} onClick={nav.openModels}>
            <Cube size={18} />
          </IconButton>
          <IconButton label="Vault" active={nav.current === 'vault'} onClick={nav.openVault}>
            <Key size={18} />
          </IconButton>
          <IconButton
            label="Settings"
            active={nav.current === 'settings'}
            onClick={nav.openSettings}
          >
            <GearSix size={18} />
          </IconButton>
        </>
      )}
      <IconButton label="Close" onClick={closePanel}>
        <X size={18} />
      </IconButton>
    </>
  )
}
