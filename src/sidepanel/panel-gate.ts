import type { LinkState } from '../shared/desktop/link'

export type PanelGate = 'chat' | 'setup' | 'pending'
export type PanelView = 'shell' | 'setup' | 'chat'

/** Show a neutral shell until the first definitive Desktop answer. */
export function panelView(gate: PanelGate): PanelView {
  return gate === 'pending' ? 'shell' : gate
}

/** Only a definitive pairing or Desktop answer can replace the last confirmed view. */
export function panelGate(previous: PanelGate, result: LinkState | null): PanelGate {
  if (!result?.definitive) {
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
