// The Text tab's derived rules: which thinking budgets fit, the speculative decoding choices,
// and the settings as request fields. Pure; settings.ts holds the shapes and the client.

import {
  REASONING_BUDGETS,
  SPECULATIVE_MODES,
  type LlmSettings,
  type SettingsPatch,
  type SpeculativeMode
} from './settings'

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

/**
 * The Text tab as request fields. The desktop's gateway forwards a request as sent and its
 * engine starts with no sampling defaults, so the desktop's own chat sends these with every
 * request and so must any other client (Off Grid AI Mobile does). Thinking budget follows the
 * desktop's rule (@offgrid/models reasoningBudgetPayload): only when thinking is not turned
 * off, and only a positive cap; Max output 0 means no cap.
 */
export function requestOptions(
  s: LlmSettings,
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

/** Agent steps are short tool decisions: low temperature, as the desktop's tool rounds use. */
export const AGENT_TEMPERATURE = 0.3
/**
 * A step's reply cap when Max output is Auto, so one step cannot run until the context fills. It also
 * bounds the final answer, and a model whose reasoning is mandatory (Gemini on OpenRouter) spends part
 * of it reasoning: 1024 cut a site review off after its first heading.
 */
export const AGENT_MAX_TOKENS = 4096

/** The Text tab as agent-step fields: its sampling, capped temperature and reply, no thinking. */
export function agentOptions(s: LlmSettings | null): Readonly<Record<string, number>> {
  const base = s ? requestOptions(s, false) : {}
  return {
    ...base,
    temperature: Math.min(base.temperature ?? AGENT_TEMPERATURE, AGENT_TEMPERATURE),
    max_tokens: base.max_tokens ?? AGENT_MAX_TOKENS
  }
}
