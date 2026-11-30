// Models, Writing, Vault, Settings and Close: on every surface of the panel, so a person is never one Back
// away from them. The chat header and every secondary screen (ui.tsx Screen) render this one
// component; Panel provides where each goes through context.
//
// The active screen's light glides from button to button as the screens change (NavHighlight).

import { createContext, useContext, type ReactNode } from 'react'
import { Cube, GearSix, Key, PenNib, X } from '@phosphor-icons/react'
import { NavHighlight } from '@offgrid/operator-ui/operator/experience'
import { closePanel } from './closePanel'
import { IconButton } from './IconButton'

export interface PanelNavTargets {
  /** The screen showing now, so its button reads as active. */
  readonly current: 'chat' | 'models' | 'settings' | 'vault' | 'writing'
  readonly openModels: () => void
  /** Scribe's writing review, as in the desktop app's menu. Absent while Scribe is switched off. */
  readonly openWriting?: () => void
  /** Absent while Vault is switched off. */
  readonly openVault?: () => void
  readonly openSettings: () => void
}

export const PanelNavContext = createContext<PanelNavTargets | null>(null)

/** The nav targets without the screens of a switched-off feature (an undefined opener drops out). */
export function navTargets(
  t: Omit<PanelNavTargets, 'openWriting' | 'openVault'> & {
    openWriting: (() => void) | undefined
    openVault: (() => void) | undefined
  }
): PanelNavTargets {
  const { openWriting, openVault, ...rest } = t
  return { ...rest, ...(openWriting ? { openWriting } : {}), ...(openVault ? { openVault } : {}) }
}

/** A screen of a feature switched off in Settings is never shown: a page's ask lands on the chat. */
export function visibleView<V extends string>(
  view: V,
  features: { vault: boolean; scribe: boolean }
): V | 'chat' {
  const off = (view === 'vault' && !features.vault) || (view === 'writing' && !features.scribe)
  return off ? 'chat' : view
}

/** One nav button with the shared gliding highlight behind it while it is the active screen. */
function NavItem(props: {
  label: string
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <span className="relative isolate grid">
      <NavHighlight
        active={props.active}
        group="panel-nav"
        className="rounded-full bg-[radial-gradient(circle,rgb(var(--og-rgb-primary)/0.16),transparent_70%)] shadow-[inset_0_0_0_1px_rgb(var(--og-rgb-primary)/0.22),0_0_16px_-6px_rgb(var(--og-rgb-primary)/0.7)]"
      />
      <IconButton label={props.label} active={props.active} onClick={props.onClick}>
        {props.children}
      </IconButton>
    </span>
  )
}

export function PanelNav() {
  const nav = useContext(PanelNavContext)
  return (
    <>
      {nav && (
        <>
          <NavItem label="Models" active={nav.current === 'models'} onClick={nav.openModels}>
            <Cube size={18} />
          </NavItem>
          {nav.openWriting && (
            <NavItem label="Writing" active={nav.current === 'writing'} onClick={nav.openWriting}>
              <PenNib size={18} />
            </NavItem>
          )}
          {nav.openVault && (
            <NavItem label="Vault" active={nav.current === 'vault'} onClick={nav.openVault}>
              <Key size={18} />
            </NavItem>
          )}
          <NavItem label="Settings" active={nav.current === 'settings'} onClick={nav.openSettings}>
            <GearSix size={18} />
          </NavItem>
        </>
      )}
      <IconButton label="Close" onClick={closePanel}>
        <X size={18} />
      </IconButton>
    </>
  )
}
