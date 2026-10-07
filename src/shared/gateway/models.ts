// The desktop's models, read and switched as a consumer (the same routes and rules as Off
// Grid AI Mobile's offGridDesktopModels.ts). Downloading and deleting stay in the desktop.
//
//   GET  /v1/models/catalog            { kinds, models: CatalogEntry[] }
//   GET  /v1/models/installed          { installed: id[] }
//   GET  /v1/models/active             { text, image, speech, transcription, ... }
//   POST /v1/models/activate  { id, kind } { success, error? }
//
// Pure: parsers and the card derivation are tested; the client rides the Transport seam.

import { call, jsonPost, type GatewayResult } from './call'
import { parseTaskRoles, type TaskKind, type TaskRolesView } from './task-roles'
import { DEFAULT_GATEWAY, type Transport } from './client'
import type { ClassifiedError } from './errors'
import { MODEL_TABS, type CatalogKind } from '../capabilities'

export { KIND_LABEL, MODEL_TABS, type CatalogKind } from '../capabilities'

/**
 * /v1/models/active names the voice slot `speech`, while the catalog calls the kind `voice`.
 * Mapped once here so no caller has to remember the mismatch.
 */
const ACTIVE_KEY: Record<CatalogKind, string> = {
  text: 'text',
  image: 'image',
  computer_use: 'computer_use',
  voice: 'speech',
  transcription: 'transcription'
}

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
  /** File names, which the desktop may report as the active id (see isActiveModel). */
  readonly files: readonly string[]
  readonly note?: string
}

export type ActiveModels = Readonly<Record<CatalogKind, string | null>>

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const optString = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const optNumber = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined

const KINDS: readonly string[] = [...MODEL_TABS, 'vision', 'chat']

function parseKind(v: unknown): CatalogEntry['kind'] {
  return typeof v === 'string' && KINDS.includes(v) ? (v as CatalogEntry['kind']) : 'other'
}

function parseEntry(raw: unknown): CatalogEntry | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id) {
    return null
  }
  const files = Array.isArray(raw.files) ? raw.files : []
  const sizeBytes = files.reduce<number>(
    (n, f) => n + (isObject(f) ? (optNumber(f.sizeBytes) ?? 0) : 0),
    0
  )
  const params = typeof raw.params === 'number' ? `${raw.params}B` : optString(raw.params)
  const org = optString(raw.org)
  const minRamGb = optNumber(raw.minRamGb)
  const note = optString(raw.availabilityNote)
  const kind = parseKind(raw.kind)
  return {
    id: raw.id,
    name: optString(raw.name) ?? raw.id,
    kind,
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
    sizeBytes,
    comingSoon: raw.availability === 'coming_soon',
    remote: typeof raw.remoteServerId === 'string' && raw.remoteServerId.length > 0,
    vision:
      kind === 'vision' ||
      (Array.isArray(raw.tags) &&
        raw.tags.some((t) => typeof t === 'string' && t.toLowerCase() === 'vision')),
    files: files.flatMap((f) =>
      isObject(f) && typeof f.name === 'string' && f.name ? [f.name] : []
    ),
    ...(org ? { org } : {}),
    ...(params ? { params } : {}),
    ...(minRamGb === undefined ? {} : { minRamGb }),
    ...(note ? { note } : {})
  }
}

export function parseCatalog(body: string): CatalogEntry[] {
  const parsed = JSON.parse(body) as { models?: unknown }
  return (Array.isArray(parsed.models) ? parsed.models : [])
    .map(parseEntry)
    .filter((e): e is CatalogEntry => e !== null)
}

export function parseInstalled(body: string): string[] {
  const parsed = JSON.parse(body) as { installed?: unknown }
  return Array.isArray(parsed.installed)
    ? parsed.installed.filter((id): id is string => typeof id === 'string')
    : []
}

export function parseActive(body: string): ActiveModels {
  const parsed = JSON.parse(body) as Record<string, unknown>
  const out = {} as Record<CatalogKind, string | null>
  for (const kind of MODEL_TABS) {
    out[kind] = optString(parsed[ACTIVE_KEY[kind]]) ?? null
  }
  return out
}

/** The model routes answer `{ success: false, error }` with a 400 rather than throwing. */
/** Every model the desktop counts active, as catalog ids: its own answer, decider included. */
export function parseActiveIds(body: string): string[] {
  const parsed = JSON.parse(body) as { ids?: unknown }
  if (!Array.isArray(parsed.ids)) {
    throw new Error('No active model list.')
  }
  return parsed.ids.filter((id): id is string => typeof id === 'string')
}

export function parseSuccess(body: string): true {
  const parsed = JSON.parse(body) as { success?: unknown; error?: unknown }
  if (parsed.success !== true) {
    throw new Error(typeof parsed.error === 'string' ? parsed.error : 'The gateway refused.')
  }
  return true
}

/** `1.2 GB`, `640 MB`. Decimal units, matching the desktop's size labels. */
export function formatBytes(bytes: number): string {
  if (bytes <= 0) {
    return '-'
  }
  if (bytes >= 1e9) {
    return `${(bytes / 1e9).toFixed(1)} GB`
  }
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`
}

const REFUSED = (message: string): ClassifiedError => ({
  kind: 'generation-failed',
  message,
  retryable: false
})

/** The model routes send `{ error: "<string>" }`; surface that string, it is specific. */
function modelFailure(_status: number, body: string): ClassifiedError {
  try {
    const parsed = JSON.parse(body) as { error?: unknown }
    if (typeof parsed.error === 'string' && parsed.error) {
      return REFUSED(parsed.error)
    }
  } catch {
    // Not JSON: fall through to the generic message.
  }
  return REFUSED('The gateway refused the request.')
}

export interface ModelInventory {
  readonly catalog: CatalogEntry[]
  readonly installed: string[]
  readonly active: ActiveModels
  /**
   * What the desktop itself counts active (GET /v1/models/active-ids). Absent from a desktop
   * older than that route, where the per-kind slots in `active` are all there is.
   */
  readonly activeIds?: readonly string[]
  /** The task models' lineups and roles, as the desktop shows them. Absent from an older one. */
  readonly taskRoles?: TaskRolesView
}

export class ModelsClient {
  constructor(
    private readonly transport: Transport,
    private readonly baseUrl: string = DEFAULT_GATEWAY
  ) {}

  private get<T>(path: string, parse: (body: string) => T): Promise<GatewayResult<T>> {
    return call(this.transport, {
      url: `${this.baseUrl}${path}`,
      init: { method: 'GET' },
      parse,
      onFailure: modelFailure
    })
  }

  private post<T>(path: string, body: unknown, parse: (b: string) => T): Promise<GatewayResult<T>> {
    return call(this.transport, {
      url: `${this.baseUrl}${path}`,
      init: jsonPost(body),
      parse,
      onFailure: modelFailure
    })
  }

  /** Catalog, installed and active in one round of three parallel requests. */
  async inventory(): Promise<GatewayResult<ModelInventory>> {
    const [catalog, installed, active, activeIds, taskRoles] = await Promise.all([
      this.get('/models/catalog', parseCatalog),
      this.get('/models/installed', parseInstalled),
      this.get('/models/active', parseActive),
      this.get('/models/active-ids', parseActiveIds),
      this.get('/models/task-roles', parseTaskRoles)
    ])
    if (!catalog.ok) {
      return catalog
    }
    if (!installed.ok) {
      return installed
    }
    if (!active.ok) {
      return active
    }
    return {
      ok: true,
      value: {
        catalog: catalog.value,
        installed: installed.value,
        active: active.value,
        ...(activeIds.ok ? { activeIds: activeIds.value } : {}),
        ...(taskRoles.ok ? { taskRoles: taskRoles.value } : {})
      }
    }
  }

  activate(id: string, kind: CatalogKind): Promise<GatewayResult<true>> {
    return this.post('/models/activate', { id, kind }, parseSuccess)
  }

  /** Give a model a task role, through the desktop's one role setter. */
  setTaskRole(
    task: TaskKind,
    role: 'decision' | 'grounding',
    modelId: string
  ): Promise<GatewayResult<true>> {
    return this.post('/models/task-role', { task, role, modelId }, parseSuccess)
  }
}
