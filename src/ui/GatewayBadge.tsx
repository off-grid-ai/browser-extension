// Gateway reachability, as a badge. Used by BOTH the popup and the side panel.
//
// Extracted the moment there was a second caller rather than after drift set in — see
// CLAUDE.md "Reuse before building".
//
// Styling follows desktop docs/DESIGN.md: a tiny uppercase widely-tracked label, muted by
// default, emerald only when live. Single accent, hierarchy from size and opacity rather
// than colour — which is why "offline" is muted grey and not red.

export type GatewayState = 'checking' | 'up' | 'down'

const LABEL: Record<GatewayState, string> = {
  checking: '···',
  up: 'Local',
  down: 'Offline'
}

const TONE: Record<GatewayState, string> = {
  checking: 'text-text-muted',
  up: 'text-primary',
  down: 'text-text-muted'
}

export function GatewayBadge({ state }: { state: GatewayState }) {
  return (
    <span className={`text-label font-normal uppercase tracking-wider ${TONE[state]}`}>
      {LABEL[state]}
    </span>
  )
}
