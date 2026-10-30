import { describe, expect, it } from 'vitest'
import {
  applyFix,
  fixAllOrder,
  fromEngine,
  isLive,
  mergeIssues,
  parseIssues,
  shiftIssues,
  stillValid,
  toScribeIssue,
  type Issue
} from './issue'

const issue = (start: number, end: number, over: Partial<Issue> = {}): Issue => ({
  id: `r:${start}:${end}`,
  start,
  end,
  category: 'spelling',
  message: 'Spelling',
  replacements: ['x'],
  rule: 'r',
  ...over
})

describe('fromEngine and toScribeIssue', () => {
  it("flattens the engine's span and names the rule, or the source when no rule", () => {
    expect(
      fromEngine({
        span: [4, 7],
        category: 'spelling',
        severity: 'warning',
        message: 'Spelling',
        replacements: ['the'],
        source: 'rules',
        ruleId: 'spelling'
      })
    ).toEqual({
      id: 'spelling:4:7',
      start: 4,
      end: 7,
      category: 'spelling',
      message: 'Spelling',
      replacements: ['the'],
      rule: 'spelling'
    })
    expect(
      fromEngine({
        span: [0, 1],
        category: 'grammar',
        severity: 'warning',
        message: 'm',
        replacements: [],
        source: 'model'
      }).rule
    ).toBe('model')
  })

  it("groups categories into the UI's four and offers Add to dictionary for spelling", () => {
    const text = 'the teh plan'
    expect(toScribeIssue(issue(4, 7), text)).toEqual({
      id: 'r:4:7',
      category: 'correctness',
      original: 'teh',
      replacements: ['x'],
      reason: 'Spelling',
      spelling: true
    })
    expect(toScribeIssue(issue(0, 3, { category: 'word-choice' }), text).category).toBe('style')
    expect(toScribeIssue(issue(0, 3, { category: 'punctuation' }), text).spelling).toBeUndefined()
  })
})

describe('the live and review split', () => {
  it('underlines correctness only while typing', () => {
    expect(isLive(issue(0, 1, { category: 'spelling' }))).toBe(true)
    expect(isLive(issue(0, 1, { category: 'punctuation' }))).toBe(true)
    expect(isLive(issue(0, 1, { category: 'clarity' }))).toBe(false)
    expect(isLive(issue(0, 1, { category: 'tone' }))).toBe(false)
  })
})

describe('mergeIssues, applyFix, shiftIssues, fixAllOrder', () => {
  it('keeps the first source on overlapping spans and sorts by position', () => {
    const merged = mergeIssues([issue(10, 14)], [issue(12, 16), issue(0, 3)])
    expect(merged.map((i) => [i.start, i.end])).toEqual([
      [0, 3],
      [10, 14]
    ])
  })

  it('applies one fix and moves the later marks by the change in length', () => {
    expect(applyFix('the teh plan', issue(4, 7), 'the')).toBe('the the plan')
    const later = shiftIssues([issue(0, 3), issue(4, 7), issue(10, 14)], {
      start: 4,
      end: 7,
      inserted: 5
    })
    expect(later.map((i) => [i.start, i.end])).toEqual([
      [0, 3],
      [12, 16]
    ])
  })

  it('fixes right to left, skipping marks with no fix', () => {
    expect(
      fixAllOrder([issue(0, 3), issue(8, 9, { replacements: [] }), issue(5, 6)]).map((i) => i.start)
    ).toEqual([5, 0])
  })

  it('keeps a mark only while its text is unchanged', () => {
    expect(stillValid('the teh plan', issue(4, 7), 'teh')).toBe(true)
    expect(stillValid('the tea plan', issue(4, 7), 'teh')).toBe(false)
    expect(stillValid('short', issue(4, 70))).toBe(false)
  })
})

describe('parseIssues', () => {
  it('reads span or start/end issues from the desktop and drops malformed ones', () => {
    const parsed = parseIssues(
      [
        { span: [0, 3], category: 'grammar', message: 'm', replacements: ['A', 3], ruleId: 'agr' },
        { start: 4, end: 6, category: 'style', message: 'm', rule: 'wordy', id: 'given' },
        { span: [2, 1], category: 'grammar', message: 'm' },
        { span: [0, 2], category: 'nope', message: 'm' },
        { span: [0, 2], category: 'grammar' },
        'junk'
      ],
      10
    )
    expect(parsed).toEqual([
      {
        id: 'agr:0:3',
        start: 0,
        end: 3,
        category: 'grammar',
        message: 'm',
        replacements: ['A'],
        rule: 'agr'
      },
      {
        id: 'given',
        start: 4,
        end: 6,
        category: 'style',
        message: 'm',
        replacements: [],
        rule: 'wordy'
      }
    ])
    expect(parseIssues('nope', 10)).toEqual([])
  })
})
