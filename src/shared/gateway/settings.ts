// Runtime model settings: the Text tab of Off Grid AI Desktop's model settings panel.
//
//   GET  /v1/settings            LlmSettings (+ read-only effectiveCtxSize, modelMaxCtx, ...)
//   POST /v1/settings  partial   { success, settings }   (loopback only; respawns on launch args)
//   GET  /v1/audio/voices        { voices: string[] }
//
// The desktop validates by type only (llm.ts setSettings) and does not clamp ranges, so the
// ranges live HERE, once, and both the sliders and the patch builder read them. A slider
// that allows a value the patch builder rejects would be two sources of truth.

import { call, jsonPost, type GatewayResult } from './call'
import { DEFAULT_GATEWAY, type Transport } from './client'

export interface NumericSetting {
  readonly key: NumericKey
  readonly label: string
  readonly min: number
  readonly max: number
  readonly step: number
  readonly hint?: string
  /** Changing it restarts the model server (desktop "Advanced (reloads the model)"). */
  readonly reloads?: boolean
}

export type NumericKey =
  'temperature' | 'topP' | 'topK' | 'minP' | 'repeatPenalty' | 'gpuLayers' | 'threads' | 'batchSize'

/** The desktop's slider ranges (SettingsPanel.tsx), so both apps offer the same controls. */
export const NUMERIC_SETTINGS: readonly NumericSetting[] = [
  { key: 'temperature', label: 'Temperature', min: 0, max: 1.5, step: 0.05 },
  { key: 'topP', label: 'Top-P', min: 0, max: 1, step: 0.05 },
  { key: 'topK', label: 'Top-K', min: 0, max: 100, step: 1 },
  { key: 'minP', label: 'Min-P', min: 0, max: 0.5, step: 0.01 },
  { key: 'repeatPenalty', label: 'Repeat penalty', min: 1, max: 1.5, step: 0.01 },
  { key: 'gpuLayers', label: 'GPU layers', min: 0, max: 99, step: 1, reloads: true },
  {
    key: 'threads',
    label: 'CPU threads',
    min: 0,
    max: 16,
    step: 1,
    hint: '0 = auto',
    reloads: true
  },
  { key: 'batchSize', label: 'Batch size', min: 64, max: 2048, step: 64, reloads: true }
]

export const KV_CACHE_TYPES = ['f16', 'q8_0', 'q4_0'] as const
export const CONTEXT_SIZES = [4096, 8192, 16384, 32768, 65536, 131072] as const
/** 0 = "Auto (until the model stops)", the desktop's label for an unset max. */
export const MAX_OUTPUT_TOKENS = [0, 512, 1024, 2048, 4096, 8192] as const

export interface LlmSettings {
  readonly temperature?: number
  readonly topP?: number
  readonly topK?: number
  readonly minP?: number
  readonly repeatPenalty?: number
  readonly gpuLayers?: number
  readonly threads?: number
  readonly batchSize?: number
  readonly ctxSize?: number
  readonly maxTokens?: number
  readonly systemPrompt?: string
  readonly kvCacheType?: (typeof KV_CACHE_TYPES)[number]
  readonly flashAttn?: boolean
  /** Read-only: the model's trained maximum context, when known. */
  readonly modelMaxCtx?: number
}

const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined

export function parseSettings(body: string): LlmSettings {
  const raw = JSON.parse(body) as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const s of NUMERIC_SETTINGS) {
    const v = num(raw[s.key])
    if (v !== undefined) {
      out[s.key] = v
    }
  }
  for (const key of ['ctxSize', 'maxTokens', 'modelMaxCtx'] as const) {
    const v = num(raw[key])
    if (v !== undefined) {
      out[key] = v
    }
  }
  if (typeof raw.systemPrompt === 'string') {
    out.systemPrompt = raw.systemPrompt
  }
  if ((KV_CACHE_TYPES as readonly unknown[]).includes(raw.kvCacheType)) {
    out.kvCacheType = raw.kvCacheType
  }
  if (typeof raw.flashAttn === 'boolean') {
    out.flashAttn = raw.flashAttn
  }
  return out as LlmSettings
}

export type SettingsPatch = Omit<LlmSettings, 'modelMaxCtx'>

/**
 * Clamp and filter a patch before it reaches the gateway.
 *
 * The desktop applies any number it is given; a slider bug here would otherwise write a
 * temperature of 40 into the user's desktop settings. Out-of-range numbers are clamped and
 * snapped to the step, unknown enum values dropped.
 */
export function sanitizePatch(patch: SettingsPatch): SettingsPatch {
  const out: Record<string, unknown> = {}
  for (const s of NUMERIC_SETTINGS) {
    const v = num(patch[s.key])
    if (v !== undefined) {
      const clamped = Math.min(s.max, Math.max(s.min, v))
      out[s.key] = Number((Math.round(clamped / s.step) * s.step).toFixed(4))
    }
  }
  const ctx = num(patch.ctxSize)
  if (ctx !== undefined && ctx >= 512) {
    out.ctxSize = Math.round(ctx)
  }
  const max = num(patch.maxTokens)
  if (max !== undefined && max >= 0) {
    out.maxTokens = Math.round(max)
  }
  if (typeof patch.systemPrompt === 'string') {
    out.systemPrompt = patch.systemPrompt.slice(0, 20_000)
  }
  if (patch.kvCacheType && KV_CACHE_TYPES.includes(patch.kvCacheType)) {
    out.kvCacheType = patch.kvCacheType
  }
  if (typeof patch.flashAttn === 'boolean') {
    out.flashAttn = patch.flashAttn
  }
  return out as SettingsPatch
}

/** Does this patch touch a launch-time argument (and so restart the model)? */
export function patchReloads(patch: SettingsPatch): boolean {
  const reloading = new Set<string>([
    ...NUMERIC_SETTINGS.filter((s) => s.reloads).map((s) => s.key),
    'ctxSize',
    'kvCacheType',
    'flashAttn'
  ])
  return Object.keys(patch).some((k) => reloading.has(k))
}

/** Context sizes to offer: the standard steps up to the model's trained maximum. */
export function contextOptions(modelMaxCtx: number | undefined): number[] {
  const all = [...CONTEXT_SIZES]
  return modelMaxCtx ? all.filter((n) => n <= modelMaxCtx) : all
}

export function parseVoices(body: string): string[] {
  const parsed = JSON.parse(body) as { voices?: unknown }
  return Array.isArray(parsed.voices)
    ? parsed.voices.filter((v): v is string => typeof v === 'string' && v.length > 0)
    : []
}

export class SettingsClient {
  constructor(
    private readonly transport: Transport,
    private readonly baseUrl: string = DEFAULT_GATEWAY
  ) {}

  get(): Promise<GatewayResult<LlmSettings>> {
    return call(this.transport, {
      url: `${this.baseUrl}/settings`,
      init: { method: 'GET' },
      parse: parseSettings
    })
  }

  update(patch: SettingsPatch): Promise<GatewayResult<LlmSettings>> {
    return call(this.transport, {
      url: `${this.baseUrl}/settings`,
      init: jsonPost(sanitizePatch(patch)),
      parse: (b) =>
        parseSettings(JSON.stringify((JSON.parse(b) as { settings?: unknown }).settings ?? {}))
    })
  }

  voices(): Promise<GatewayResult<string[]>> {
    return call(this.transport, {
      url: `${this.baseUrl}/audio/voices`,
      init: { method: 'GET' },
      parse: parseVoices
    })
  }
}
