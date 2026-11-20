import { describe, expect, it } from 'vitest'
import { ERROR_COPY } from '@offgrid/writing'
import {
  awayLine,
  FAILURE_COPY,
  FAILURE_STEP_LABEL,
  failureStep,
  learnedLine,
  learnedWord,
  SCRIBE_COPY
} from './copy'

describe('Scribe copy', () => {
  it("says what Wrong taught in shared's words: the word, a muted rule, or Noted", () => {
    expect(learnedWord('Wednesday')).toBe(`Won't flag "Wednesday" again`)
    expect(learnedLine({ kind: 'term', term: 'Wednesday' })).toBe(learnedWord('Wednesday'))
    expect(learnedLine(null)).toBe('Noted')
  })

  it("names each failure in shared's words for its code", () => {
    expect(FAILURE_COPY.no_model).toBe(ERROR_COPY['no-model'])
    expect(FAILURE_COPY.failed).toBe(ERROR_COPY.internal)
  })

  it('gives the away line with its next step', () => {
    expect(awayLine('offline')).toBe('Open Off Grid AI to check writing')
    expect(awayLine('pro_required')).toBe(ERROR_COPY['not-pro'])
    expect(SCRIBE_COPY.badge(1)).toBe('1 writing issue')
    expect(SCRIBE_COPY.badge(2)).toBe('2 writing issues')
    expect(SCRIBE_COPY.badge(0)).toBe('No writing issues')
  })
})

describe('the step after a writing failure', () => {
  it('sends each failure to what fixes it, from where the person is', () => {
    expect(failureStep('no_model')).toBe('models')
    expect(failureStep('not_paired')).toBe('pair')
    expect(failureStep('offline')).toBe('open-desktop')
    expect(failureStep('pro_required')).toBe('open-desktop')
    expect(failureStep('grammar_downloading')).toBe('retry')
    expect(failureStep('failed')).toBe('retry')
  })

  it('labels every step', () => {
    expect(FAILURE_STEP_LABEL.models).toBe('Choose model')
    expect(FAILURE_STEP_LABEL['open-desktop']).toBe('Open Off Grid AI')
    expect(FAILURE_STEP_LABEL.retry).toBe('Try again')
    expect(FAILURE_STEP_LABEL.pair).toBe('Pair with desktop')
  })
})
