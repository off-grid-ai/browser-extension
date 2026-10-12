// Keep the panel's status contract while obtaining all model data over the sealed link.
import type { DesktopLink } from './link'
import type { Model } from '../gateway/client'
import { describe } from '../gateway/errors'
import type { ProbeResult } from '../messaging/contracts'
import type { ModelsInventoryResponse } from '../bridge/media-protocol'

function panelModels(inventory: ModelsInventoryResponse, voices: string[]): Model[] {
  const models: Model[] = inventory.catalog
    .filter((m) => inventory.installed.includes(m.id))
    .map((m) => ({
      id: m.id,
      ownedBy: m.org ?? 'local',
      kind:
        m.kind === 'voice'
          ? 'speech'
          : m.kind === 'text' || m.kind === 'chat'
            ? 'chat'
            : m.kind === 'computer_use' || m.kind === 'other'
              ? 'unknown'
              : m.kind,
      ...(m.kind === 'voice' ? { voices } : {})
    }))
  const active = inventory.active.text
  if (active && !models.some((m) => m.id === active)) {
    models.push({ id: active, ownedBy: 'local', kind: 'chat' })
  }
  return models
}

export async function probeDesktopModels(
  desktop: Pick<DesktopLink, 'modelInventory' | 'voices'>
): Promise<ProbeResult> {
  try {
    const inventory = await desktop.modelInventory()
    if (!inventory.active.text) {
      return { reachable: false, error: describe('no-model-active') }
    }
    const voices = await desktop.voices()
    return { reachable: true, models: panelModels(inventory, voices) }
  } catch {
    return { reachable: false, error: describe('gateway-unreachable') }
  }
}
