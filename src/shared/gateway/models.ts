// Model display metadata. Inventory and activation use the sealed Desktop link.
import type { TextSettings } from '../bridge/settings'
import type { TaskRolesView } from './task-roles'
import type { CatalogKind } from '../capabilities'
export { KIND_LABEL, MODEL_TABS, type CatalogKind } from '../capabilities'

export interface CatalogEntry {
  readonly id: string
  readonly name: string
  /** The desktop's kind. `vision` and `chat` models are text models (vision reads images). */
  readonly kind: CatalogKind | 'vision' | 'chat' | 'other'
  readonly org?: string
  readonly params?: string
  readonly minRamGb?: number
  readonly tags: readonly string[]
  readonly sizeBytes: number
  readonly comingSoon: boolean
  /** Served by a remote server the desktop is connected to (OpenRouter, another machine). */
  readonly remote: boolean
  /** A vision kind, or the catalog's Vision tag. */
  readonly vision: boolean
  /** File names for display metadata. Desktop supplies active flags. */
  readonly files: readonly string[]
  readonly note?: string
}

export type ActiveModels = Readonly<Record<CatalogKind, string | null>>

export function formatBytes(bytes: number): string {
  if (bytes <= 0) {
    return '-'
  }
  if (bytes >= 1e9) {
    return `${(bytes / 1e9).toFixed(1)} GB`
  }
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`
}

export interface ModelInventory {
  readonly modelsByTab?: TextSettings['modelsByTab']
  readonly catalog: CatalogEntry[]
  readonly installed: string[]
  readonly active: ActiveModels
  /**
   * What Desktop counts active in its sealed inventory. Optional in older saved UI fixtures.
   */
  readonly activeIds?: readonly string[]
  /** The task models' lineups and roles, as the desktop shows them. Absent from an older one. */
  readonly taskRoles?: TaskRolesView
}
