/** The desktop's "Generation details": what a finished answer cost. All optional. */
export interface GenerationMetrics {
  readonly model?: string
  readonly promptTokens?: number
  readonly completionTokens?: number
  readonly tokensPerSecond?: number
}
