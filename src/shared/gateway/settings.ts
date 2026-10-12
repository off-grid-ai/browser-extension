// Text display ranges and voice parsing. Text settings travel through the paired bridge.

import { call, type GatewayResult } from './call'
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

  voices(): Promise<GatewayResult<string[]>> {
    return call(this.transport, {
      url: `${this.baseUrl}/audio/voices`,
      init: { method: 'GET' },
      parse: parseVoices
    })
  }
}
