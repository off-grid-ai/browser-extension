// Gateway reachability, as a badge. Used by BOTH the popup and the side panel.
//
// Extracted the moment there was a second caller rather than after drift set in — see
// CLAUDE.md "Reuse before building". Two surfaces showing the same kind of thing MUST use
// the same component.

export type GatewayState = 'checking' | 'up' | 'down'

const LABEL: Record<GatewayState, string> = {
  checking: '...',
  up: 'Local',
  down: 'Offline'
}

const TONE: Record<GatewayState, string> = {
  checking: 'text-neutral-500',
  up: 'text-emerald-400',
  down: 'text-neutral-500'
}

export function GatewayBadge({ state }: { state: GatewayState }) {
  return (
    <span className={`text-[10px] uppercase tracking-wider ${TONE[state]}`}>{LABEL[state]}</span>
  )
}
