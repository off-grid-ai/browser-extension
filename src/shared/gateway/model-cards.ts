// Which models a Models tab shows and in what order, and the chat picker's choices. Pure,
// split from models.ts (parsers and client) to keep each file one job.

import type { CatalogKind } from '../capabilities'
import type { ActiveModels, CatalogEntry, ModelInventory } from './models'

/**
 * Which tab a model shows on, the desktop's rule (ModelsScreen + @offgrid/models
 * modelSupportsKind): its own kind, vision models on Text too, grounders on Computer use too.
 */
export function showsOnTab(e: Pick<CatalogEntry, 'kind' | 'grounder'>, tab: CatalogKind): boolean {
  return (
    e.kind === tab ||
    (tab === 'text' && e.kind === 'vision') ||
    (tab === 'computer_use' && e.grounder)
  )
}

export type CardState = 'active' | 'installed'

export interface ModelCard extends CatalogEntry {
  readonly state: CardState
}

/**
 * True when the desktop reports this model active. The desktop stores some slots by file
 * name (image), so a model's files are aliases for its id - the same rule as Off Grid AI
 * Mobile (offGridDesktopModels.ts activeOptionId).
 */
export function isActiveModel(e: Pick<CatalogEntry, 'id' | 'files'>, activeId: string | null) {
  return activeId !== null && (e.id === activeId || e.files.includes(activeId))
}

/**
 * The models a tab offers to switch to: what the desktop has installed, plus models served
 * by a remote server it is connected to. Downloading stays in the desktop. Active first,
 * then catalog order. An optional query filters on name, org and tags.
 */
export function modelCards(
  input: {
    catalog: readonly CatalogEntry[]
    installed: readonly string[]
    active: ActiveModels
  },
  kind: CatalogKind,
  query = ''
): ModelCard[] {
  const installed = new Set(input.installed)
  const q = query.trim().toLowerCase()
  return input.catalog
    .filter((e) => showsOnTab(e, kind))
    .filter((e) => installed.has(e.id) || (e.remote && !e.comingSoon))
    .filter(
      (e) => !q || [e.name, e.org ?? '', ...e.tags].some((field) => field.toLowerCase().includes(q))
    )
    .map((e): ModelCard => ({
      ...e,
      state: isActiveModel(e, input.active[kind]) ? 'active' : 'installed'
    }))
    .map((card, index) => ({ card, index }))
    .sort(
      (a, b) =>
        Number(b.card.state === 'active') - Number(a.card.state === 'active') || a.index - b.index
    )
    .map(({ card }) => card)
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
