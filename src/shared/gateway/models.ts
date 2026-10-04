// Model management: browse the catalog, download, activate, delete.
//
// The same operations as the Models screen in Off Grid AI Desktop, over the gateway routes
// that screen's backend already exposes (desktop src/main/model-server.ts, models-manager.ts):
//
//   GET  /v1/models/catalog            { kinds, models: CatalogEntry[] }
//   GET  /v1/models/installed          { installed: id[] }
//   GET  /v1/models/active             { text, computer_use, image, speech, transcription }
//   POST /v1/models/pull      { id }   202 { status: 'started' }
//   GET  /v1/models/pull/status?id=    DownloadProgress | { status: 'idle' }
//   POST /v1/models/cancel    { id }   { cancelled }
//   POST /v1/models/activate  { id, kind } { success, error? }
//   POST /v1/models/delete    { id }   { success, error? }
//
// Pure: parsers and the card derivation are tested; the client rides the Transport seam.

import { call, jsonPost, type GatewayResult } from './call'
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
  readonly kind: CatalogKind | 'other'
  readonly org?: string
  readonly params?: string
  readonly minRamGb?: number
  readonly tags: readonly string[]
  readonly sizeBytes: number
  readonly comingSoon: boolean
  /** Served by a remote server the desktop is connected to (OpenRouter, another machine). */
  readonly remote: boolean
  /** The catalog marks vision support with a tag. */
  readonly vision: boolean
  readonly note?: string
}

export type ActiveModels = Readonly<Record<CatalogKind, string | null>>

export interface DownloadProgress {
  readonly status: 'idle' | 'queued' | 'downloading' | 'completed' | 'failed' | 'cancelled'
  readonly percent: number
  readonly downloadedBytes?: number
  readonly totalBytes?: number
  readonly bytesPerSecond?: number
  readonly error?: string
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const optString = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const optNumber = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined

function parseKind(v: unknown): CatalogEntry['kind'] {
  return typeof v === 'string' && (MODEL_TABS as readonly string[]).includes(v)
    ? (v as CatalogKind)
    : 'other'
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
  return {
    id: raw.id,
    name: optString(raw.name) ?? raw.id,
    kind: parseKind(raw.kind),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [],
    sizeBytes,
    comingSoon: raw.availability === 'coming_soon',
    remote: typeof raw.remoteServerId === 'string' && raw.remoteServerId.length > 0,
    vision:
      Array.isArray(raw.tags) &&
      raw.tags.some((t) => typeof t === 'string' && t.toLowerCase() === 'vision'),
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

const STATUSES = new Set(['idle', 'queued', 'downloading', 'completed', 'failed', 'cancelled'])

export function parseProgress(body: string): DownloadProgress {
  const p = JSON.parse(body) as Record<string, unknown>
  const status = typeof p.status === 'string' && STATUSES.has(p.status) ? p.status : 'idle'
  const fields = {
    downloadedBytes: optNumber(p.downloadedBytes),
    totalBytes: optNumber(p.totalBytes),
    bytesPerSecond: optNumber(p.bytesPerSecond),
    error: optString(p.error)
  }
  return {
    status: status as DownloadProgress['status'],
    percent: Math.max(0, Math.min(100, Math.round(optNumber(p.percent) ?? 0))),
    ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
  }
}

/** The model routes answer `{ success: false, error }` with a 400 rather than throwing. */
export function parseSuccess(body: string): true {
  const parsed = JSON.parse(body) as { success?: unknown; error?: unknown }
  if (parsed.success !== true) {
    throw new Error(typeof parsed.error === 'string' ? parsed.error : 'The gateway refused.')
  }
  return true
}

export type CardState = 'active' | 'installed' | 'available' | 'coming-soon'

export interface ModelCard extends CatalogEntry {
  readonly state: CardState
}

const STATE_ORDER: Record<CardState, number> = {
  active: 0,
  installed: 1,
  available: 2,
  'coming-soon': 3
}

/**
 * The cards for one tab, sorted the way the desktop sorts them: Active, then Installed, then
 * Available, then Coming soon; catalog order within each. An optional query filters on name,
 * org and tags.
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
    .filter((e) => e.kind === kind)
    .filter(
      (e) => !q || [e.name, e.org ?? '', ...e.tags].some((field) => field.toLowerCase().includes(q))
    )
    .map((e): ModelCard => {
      const state: CardState =
        input.active[kind] === e.id
          ? 'active'
          : installed.has(e.id)
            ? 'installed'
            : e.comingSoon
              ? 'coming-soon'
              : 'available'
      return { ...e, state }
    })
    .map((card, index) => ({ card, index }))
    .sort((a, b) => STATE_ORDER[a.card.state] - STATE_ORDER[b.card.state] || a.index - b.index)
    .map(({ card }) => card)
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

/** `"1.2 GB of 4.0 GB · 12 MB/s"`, the line under a download bar. */
export function progressLine(p: DownloadProgress): string {
  if (p.status === 'queued') {
    return 'Queued'
  }
  const parts: string[] = []
  if (p.downloadedBytes !== undefined && p.totalBytes) {
    parts.push(`${formatBytes(p.downloadedBytes)} of ${formatBytes(p.totalBytes)}`)
  }
  if (p.bytesPerSecond) {
    parts.push(`${formatBytes(p.bytesPerSecond)}/s`)
  }
  return parts.join(' · ') || `${p.percent}%`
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
    const [catalog, installed, active] = await Promise.all([
      this.get('/models/catalog', parseCatalog),
      this.get('/models/installed', parseInstalled),
      this.get('/models/active', parseActive)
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
      value: { catalog: catalog.value, installed: installed.value, active: active.value }
    }
  }

  pull(id: string): Promise<GatewayResult<true>> {
    return this.post('/models/pull', { id }, () => true as const)
  }

  progress(id: string): Promise<GatewayResult<DownloadProgress>> {
    return this.get(`/models/pull/status?id=${encodeURIComponent(id)}`, parseProgress)
  }

  cancel(id: string): Promise<GatewayResult<true>> {
    return this.post('/models/cancel', { id }, () => true as const)
  }

  activate(id: string, kind: CatalogKind): Promise<GatewayResult<true>> {
    return this.post('/models/activate', { id, kind }, parseSuccess)
  }

  remove(id: string): Promise<GatewayResult<true>> {
    return this.post('/models/delete', { id }, parseSuccess)
  }
}

export interface TextModelChoices {
  /** The desktop's active text model, if any. */
  readonly current: ModelCard | null
  readonly onDevice: readonly ModelCard[]
  readonly remote: readonly ModelCard[]
}

/**
 * Every text model the user can switch to from the chat picker: installed on this machine,
 * or served by a remote server the desktop is connected to. Active first in each group.
 */
export function textModelChoices(input: ModelInventory): TextModelChoices {
  const cards = modelCards(input, 'text').filter(
    (c) =>
      c.state === 'active' || c.state === 'installed' || (c.remote && c.state !== 'coming-soon')
  )
  return {
    current: cards.find((c) => c.state === 'active') ?? null,
    onDevice: cards.filter((c) => !c.remote),
    remote: cards.filter((c) => c.remote)
  }
}
