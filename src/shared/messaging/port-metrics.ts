import type { GenerationMetrics } from '../chat/generation-metrics'

export function doneEvent(raw: unknown): { type: 'done'; metrics?: GenerationMetrics } {
  const metrics =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? cleanMetrics(raw as Record<string, unknown>)
      : undefined
  return metrics ? { type: 'done', metrics } : { type: 'done' }
}

/** Keep only the metric fields with the right types; the panel renders them as text. */
function cleanMetrics(raw: Record<string, unknown>): GenerationMetrics | undefined {
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined
  const out: Record<string, unknown> = {
    model: typeof raw.model === 'string' && raw.model.length <= 200 ? raw.model : undefined,
    promptTokens: num(raw.promptTokens),
    completionTokens: num(raw.completionTokens),
    tokensPerSecond: num(raw.tokensPerSecond)
  }
  const kept = Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined))
  return Object.keys(kept).length ? (kept as GenerationMetrics) : undefined
}
