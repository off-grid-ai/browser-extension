import { describe, expect, it } from 'vitest'
import { awayLine, learnedLine, SCRIBE_COPY } from './copy'

describe('Scribe copy', () => {
  it('says what Wrong taught: the word, or that the rule is muted', () => {
    expect(learnedLine({ kind: 'term', term: 'Wednesday' }, 'wednesday')).toBe(
      `Won't flag "Wednesday" again`
    )
    expect(learnedLine({ kind: 'rule-muted', ruleId: 'passive' }, 'was done')).toBe(
      SCRIBE_COPY.mutedRule
    )
    expect(learnedLine(null, 'Raahil')).toBe(`Won't flag "Raahil" again`)
  })

  it('gives the away line with its next step', () => {
    expect(awayLine('offline')).toBe('Open Off Grid to check writing')
    expect(awayLine('pro_required')).toBe('Writing help needs Off Grid Pro.')
    expect(SCRIBE_COPY.badge(1)).toBe('1 writing issue')
    expect(SCRIBE_COPY.badge(2)).toBe('2 writing issues')
    expect(SCRIBE_COPY.badge(0)).toBe('No writing issues')
  })
})
