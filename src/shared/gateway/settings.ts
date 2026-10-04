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
  /** Shown until the desktop reports a value, when that is not the minimum. */
  readonly fallback?: number
}

export type NumericKey =
  | 'temperature'
  | 'maxToolCalls'
  | 'topP'
  | 'topK'
  | 'minP'
  | 'repeatPenalty'
  | 'gpuLayers'
  | 'threads'
  | 'batchSize'

/** The desktop's slider ranges (SettingsPanel.tsx), so both apps offer the same controls. */
export const NUMERIC_SETTINGS: readonly NumericSetting[] = [
  { key: 'temperature', label: 'Temperature', min: 0, max: 1.5, step: 0.05 },
  // @offgrid/models tool-execution-policy: 1 to 100, default 25.
  {
    key: 'maxToolCalls',
    label: 'Maximum tool calls',
    min: 1,
    max: 100,
    step: 1,
    fallback: 25,
    hint: 'Limit per reply'
  },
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

/** @offgrid/models reasoning-budget: 0 is Auto (no cap); the rest are token caps. */
export const REASONING_BUDGETS = [0, 512, 1024, 2048, 4096, 8192] as const

export const SPECULATIVE_MODES = ['off', 'ngram', 'mtp', 'draft', 'dflash'] as const
export type SpeculativeMode = (typeof SPECULATIVE_MODES)[number]

export interface LlmSettings {
  readonly temperature?: number
  readonly maxToolCalls?: number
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
  readonly reasoningBudget?: number
  readonly speculativeDecoding?: SpeculativeMode
  /** File name of an installed GGUF used for draft or DFlash decoding. */
  readonly draftModel?: string
  /** Read-only: the model's trained maximum context, when known. */
  readonly modelMaxCtx?: number
  /** Read-only: the active model has MTP prediction heads. */
  readonly supportsMtp?: boolean
  /** Read-only: installed GGUFs the desktop accepts as a draft / DFlash model. */
  readonly compatibleDraftModels?: readonly string[]
  readonly compatibleDflashModels?: readonly string[]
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
  for (const key of ['ctxSize', 'maxTokens', 'modelMaxCtx', 'reasoningBudget'] as const) {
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
  for (const key of ['flashAttn', 'supportsMtp'] as const) {
    if (typeof raw[key] === 'boolean') {
      out[key] = raw[key]
    }
  }
  if ((SPECULATIVE_MODES as readonly unknown[]).includes(raw.speculativeDecoding)) {
    out.speculativeDecoding = raw.speculativeDecoding
  }
  if (typeof raw.draftModel === 'string') {
    out.draftModel = raw.draftModel
  }
  for (const key of ['compatibleDraftModels', 'compatibleDflashModels'] as const) {
    const list = raw[key]
    if (Array.isArray(list)) {
      out[key] = list.filter((f): f is string => typeof f === 'string' && FILE_NAME.test(f))
    }
  }
  return out as LlmSettings
}

/** A bare GGUF file name: no path, so a patch can never point the desktop elsewhere. */
const FILE_NAME = /^[\w.-]{1,200}$/

export type SettingsPatch = Omit<
  LlmSettings,
  'modelMaxCtx' | 'supportsMtp' | 'compatibleDraftModels' | 'compatibleDflashModels'
>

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
  return { ...out, ...sanitizeChoices(patch) } as SettingsPatch
}

/** The listed-value fields of a patch: kept only when the desktop offers that value. */
function sanitizeChoices(patch: SettingsPatch): SettingsPatch {
  const out: Record<string, unknown> = {}
  if (patch.kvCacheType && KV_CACHE_TYPES.includes(patch.kvCacheType)) {
    out.kvCacheType = patch.kvCacheType
  }
  if (typeof patch.flashAttn === 'boolean') {
    out.flashAttn = patch.flashAttn
  }
  if ((REASONING_BUDGETS as readonly unknown[]).includes(patch.reasoningBudget)) {
    out.reasoningBudget = patch.reasoningBudget
  }
  if (patch.speculativeDecoding && SPECULATIVE_MODES.includes(patch.speculativeDecoding)) {
    out.speculativeDecoding = patch.speculativeDecoding
  }
  if (typeof patch.draftModel === 'string' && FILE_NAME.test(patch.draftModel)) {
    out.draftModel = patch.draftModel
  }
  return out as SettingsPatch
}

/** Does this patch touch a launch-time argument (and so restart the model)? */
export function patchReloads(patch: SettingsPatch): boolean {
  const reloading = new Set<string>([
    ...NUMERIC_SETTINGS.filter((s) => s.reloads).map((s) => s.key),
    'ctxSize',
    'kvCacheType',
    'flashAttn',
    'speculativeDecoding',
    'draftModel'
  ])
  return Object.keys(patch).some((k) => reloading.has(k))
}

/** Context sizes to offer: the standard steps up to the model's trained maximum. */
export function contextOptions(modelMaxCtx: number | undefined): number[] {
  const all = [...CONTEXT_SIZES]
  return modelMaxCtx ? all.filter((n) => n <= modelMaxCtx) : all
}

/** The desktop's label for a thinking budget ("Auto (unrestricted)", "512 tokens", "2K tokens"). */
export function reasoningBudgetLabel(value: number): string {
  if (value <= 0) {
    return 'Auto (unrestricted)'
  }
  return `${value >= 1024 ? `${value / 1024}K` : value} tokens`
}

/** Thinking must fit inside the answer: Max output, or the context window when that is Auto. */
export function reasoningBudgetOptions(s: LlmSettings): number[] {
  const ceiling = s.maxTokens ? s.maxTokens : (s.ctxSize ?? 0)
  return REASONING_BUDGETS.filter((b) => b === 0 || ceiling <= 0 || b <= ceiling)
}

/** A Max output or context change that leaves thinking above its ceiling also lowers it. */
export function withBudgetFit(s: LlmSettings, patch: SettingsPatch): SettingsPatch {
  const next = { ...s, ...patch }
  const budget = next.reasoningBudget ?? 0
  if (budget === 0 || reasoningBudgetOptions(next).includes(budget)) {
    return patch
  }
  return { ...patch, reasoningBudget: Math.max(...reasoningBudgetOptions(next)) }
}

const SPECULATIVE_LABELS: Record<SpeculativeMode, string> = {
  off: 'Off',
  ngram: 'N-gram',
  mtp: 'MTP',
  draft: 'Draft model',
  dflash: 'DFlash'
}

const draftsFor = (s: LlmSettings, mode: SpeculativeMode): readonly string[] =>
  (mode === 'dflash' ? s.compatibleDflashModels : s.compatibleDraftModels) ?? []

/** The desktop's Speculative decoding choices, each usable only when the model allows it. */
export function speculativeOptions(
  s: LlmSettings
): { value: SpeculativeMode; label: string; disabled: boolean }[] {
  return SPECULATIVE_MODES.map((mode) => {
    const disabled =
      (mode === 'mtp' && s.supportsMtp === false) ||
      ((mode === 'draft' || mode === 'dflash') && draftsFor(s, mode).length === 0)
    const label =
      mode === 'mtp' && s.supportsMtp === false
        ? 'MTP - not supported by this model'
        : SPECULATIVE_LABELS[mode]
    return { value: mode, label, disabled }
  })
}

/** The draft models offered for the current mode (none unless it is draft or DFlash). */
export function draftModelOptions(s: LlmSettings): readonly string[] {
  const mode = s.speculativeDecoding ?? 'off'
  return mode === 'draft' || mode === 'dflash' ? draftsFor(s, mode) : []
}

/** Switching to draft or DFlash picks a compatible model when the current one is not. */
export function speculativeChange(s: LlmSettings, mode: SpeculativeMode): SettingsPatch {
  const drafts = draftsFor(s, mode)
  const needsDraft = (mode === 'draft' || mode === 'dflash') && !drafts.includes(s.draftModel ?? '')
  return needsDraft && drafts[0]
    ? { speculativeDecoding: mode, draftModel: drafts[0] }
    : { speculativeDecoding: mode }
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
