import type { LinkState } from '../shared/desktop/link'

export type PanelGate = 'chat' | 'setup' | 'pending' | 'offline'
export type PanelView = 'shell' | 'setup' | 'chat' | 'offline'

/** Show a neutral shell while pending; unavailable Desktop opens the offline page. */
export function panelView(gate: PanelGate): PanelView {
  return gate === 'pending' ? 'shell' : gate
}

/** An unavailable first probe opens offline. Only definitive answers replace other views. */
export function panelGate(previous: PanelGate, result: LinkState | null): PanelGate {
  if (!result?.definitive) {
    if (previous === 'pending' && result?.mode === 'unavailable') {
      return 'offline'
    }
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
