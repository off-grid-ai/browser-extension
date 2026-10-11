import type { LinkState } from '../shared/desktop/link'

export type PanelGate = 'chat' | 'setup' | 'pending'

/** Pending polls keep the chat shell visible. Only setup replaces it. */
export function showsSetup(gate: PanelGate): boolean {
  return gate === 'setup'
}

/** Only a definitive pairing or Desktop answer can replace the last confirmed view. */
export function panelGate(previous: PanelGate, result: LinkState | null): PanelGate {
  if (!result?.reachable) {
    return previous
  }
  if (!result.paired) {
    return 'setup'
  }
  if (!result.features) {
    return 'setup'
  }
  return result.features.pro ? 'chat' : 'setup'
}
