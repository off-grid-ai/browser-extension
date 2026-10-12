// Synthetic Desktop request formatting. The extension sends sealed chat RPC only.
import type { TextSettings } from '../../src/shared/bridge/settings'

/**
 * The Text tab as request fields. The desktop's gateway forwards a request as sent and its
 * engine starts with no sampling defaults, so the desktop's own chat sends these with every
 * request and so must any other client (Off Grid AI Mobile does). Thinking budget follows the
 * desktop's rule (@offgrid/models reasoningBudgetPayload): only when thinking is not turned
 * off, and only a positive cap; Max output 0 means no cap.
 */
export function requestOptions(
  s: TextSettings,
  thinking: boolean | undefined
): Readonly<Record<string, number>> {
  const out: Record<string, number> = {}
  const pairs = [
    ['temperature', s.temperature],
    ['top_p', s.topP],
    ['top_k', s.topK],
    ['min_p', s.minP],
    ['repeat_penalty', s.repeatPenalty]
  ] as const
  for (const [key, value] of pairs) {
    if (value !== undefined) {
      out[key] = value
    }
  }
  if (s.maxTokens) {
    out.max_tokens = s.maxTokens
  }
  if (thinking !== false && s.reasoningBudget && s.reasoningBudget > 0) {
    out.reasoning_budget_tokens = s.reasoningBudget
  }
  return out
}
