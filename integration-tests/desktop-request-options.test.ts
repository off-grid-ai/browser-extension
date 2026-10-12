import { describe, expect, it } from 'vitest'
import { requestOptions } from '../e2e/fixtures/request-options'

describe('requestOptions: the Text tab on every chat request', () => {
  const s = {
    temperature: 0.6,
    topP: 0.9,
    topK: 40,
    minP: 0.05,
    repeatPenalty: 1.1,
    maxTokens: 1024,
    reasoningBudget: 512
  }

  it('sends the sampling values, Max output and the thinking budget', () => {
    expect(requestOptions(s, undefined)).toEqual({
      temperature: 0.6,
      top_p: 0.9,
      top_k: 40,
      min_p: 0.05,
      repeat_penalty: 1.1,
      max_tokens: 1024,
      reasoning_budget_tokens: 512
    })
  })

  it('sends no cap for Auto, and no budget when thinking is off or Auto', () => {
    const auto = requestOptions({ ...s, maxTokens: 0, reasoningBudget: 0 }, undefined)
    expect(auto).not.toHaveProperty('max_tokens')
    expect(auto).not.toHaveProperty('reasoning_budget_tokens')
    expect(requestOptions(s, false)).not.toHaveProperty('reasoning_budget_tokens')
    expect(requestOptions({}, true)).toEqual({})
  })
})
