// How a message's time, duration and Generation details read, as the desktop shows them
// (MemoryChat AssistantMessageActions / MessageMetadata). Pure.

import type { GenerationMetrics } from '../chat/generation-metrics'

/** "820ms", "4.2s", "1m 05s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${Math.round(ms)}ms`
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)}s`
  }
  const s = Math.floor((ms % 60_000) / 1000)
  return `${Math.floor(ms / 60_000)}m ${String(s).padStart(2, '0')}s`
}

/** "3:42 PM", in the person's locale. */
export function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

/** One line: model · tokens in · tokens out · speed. Empty when there is nothing to say. */
export function metricsLine(m: GenerationMetrics | undefined): string {
  if (!m) {
    return ''
  }
  return [
    m.model,
    m.promptTokens === undefined ? undefined : `${m.promptTokens} prompt tokens`,
    m.completionTokens === undefined ? undefined : `${m.completionTokens} output tokens`,
    m.tokensPerSecond === undefined ? undefined : `${m.tokensPerSecond.toFixed(1)} tok/s`
  ]
    .filter(Boolean)
    .join(' · ')
}
