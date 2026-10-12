// Which models a Models tab shows and in what order, and the chat picker's choices. Pure,
// split from models.ts (parsers and client) to keep each file one job.

import { UPDATE_DESKTOP } from '../desktop/settings-options'
import type { CatalogKind } from '../capabilities'
import type { CatalogEntry, ModelInventory } from './models'

export type CardState = 'active' | 'installed'

export interface ModelCard extends CatalogEntry {
  readonly state: CardState
  readonly disabled?: boolean
  readonly reason?: string
}

/** Render Desktop's tab entries, preserving its active flags and order. */
export function modelCards(input: ModelInventory, kind: CatalogKind, query = ''): ModelCard[] {
  const q = query.trim().toLowerCase()
  const choices =
    input.modelsByTab === undefined
      ? input.active[kind]
        ? [{ id: input.active[kind]!, label: input.active[kind]!, active: true }]
        : []
      : (input.modelsByTab[kind] ?? [])
  return choices
    .map((choice): ModelCard => {
      const entry = input.catalog.find((model) => model.id === choice.id)
      return {
        id: choice.id,
        kind,
        tags: [],
        sizeBytes: 0,
        comingSoon: false,
        remote: false,
        vision: false,
        files: [],
        ...entry,
        name: choice.label,
        state: choice.active ? 'active' : 'installed',
        ...(input.modelsByTab === undefined ? { disabled: true, reason: UPDATE_DESKTOP } : {})
      }
    })
    .filter(
      (entry) =>
        !q ||
        [entry.name, entry.org ?? '', ...entry.tags].some((field) =>
          field.toLowerCase().includes(q)
        )
    )
}

export interface TextModelChoices {
  /** The desktop's active text model, if any. */
  readonly current: ModelCard | null
  readonly onDevice: readonly ModelCard[]
  readonly remote: readonly ModelCard[]
}

/** The chat picker's choices: the Text tab's cards, split by where they run. */
export function textModelChoices(input: ModelInventory): TextModelChoices {
  const cards = modelCards(input, 'text')
  return {
    current: cards.find((c) => c.state === 'active') ?? null,
    onDevice: cards.filter((c) => !c.remote),
    remote: cards.filter((c) => c.remote)
  }
}
