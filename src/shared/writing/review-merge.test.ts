import { describe, expect, it } from 'vitest'
import { mergeReview } from './review-merge'
import { NO_SIGNALS } from './signals'
import type { Issue } from './issue'

const TEXT = 'I will recieve the files tomorow.'
const spelling = (start: number, end: number, fix: string): Issue => ({
  id: `spelling:${start}:${end}`,
  start,
  end,
  category: 'spelling',
  message: 'Possible spelling mistake',
  replacements: [fix],
  rule: 'spelling'
})
const LOCAL = [spelling(7, 14, 'receive'), spelling(25, 32, 'tomorrow')]

describe('mergeReview', () => {
  it('never reads clean while the live check finds misspellings the desktop did not', () => {
    const merged = mergeReview(
      { ok: true, score: 100, clean: true, issues: [], signals: NO_SIGNALS },
      LOCAL,
      TEXT
    )
    expect(merged.ok && merged.issues.map((i) => TEXT.slice(i.start, i.end))).toEqual([
      'recieve',
      'tomorow'
    ])
    expect(merged.ok && merged.score).toBeLessThan(100)
    expect(merged.ok && merged.clean).toBe(false)
  })

  it("keeps the desktop's own finding at a place both found, and its signals", () => {
    const desktop = { ...spelling(7, 14, 'receive'), id: 'desktop', rule: 'model-free' }
    const signals = {
      youWe: { you: 3, we: 1, ratio: 3, target: 2, meetsTarget: true },
      wallOfText: [],
      soWhat: []
    }
    const merged = mergeReview(
      { ok: true, score: 90, clean: false, issues: [desktop], signals },
      LOCAL,
      TEXT
    )
    expect(merged.ok && merged.issues.map((i) => i.id)).toEqual(['desktop', 'spelling:25:32'])
    expect(merged.ok && merged.signals).toEqual(signals)
  })

  it('still shows the live check when the desktop is not running or failed', () => {
    for (const reason of ['offline', 'failed'] as const) {
      const merged = mergeReview({ ok: false, reason }, LOCAL, TEXT)
      expect(merged.ok && merged.issues).toHaveLength(2)
    }
  })

  it('says why when Scribe is not on for this person, rather than reviewing anyway', () => {
    expect(mergeReview({ ok: false, reason: 'pro_required' }, LOCAL, TEXT)).toEqual({
      ok: false,
      reason: 'pro_required'
    })
  })

  it('scores clean text at the top', () => {
    const merged = mergeReview(
      { ok: true, score: null, clean: null, issues: [], signals: NO_SIGNALS },
      [],
      'All good here.'
    )
    expect(merged.ok && merged.score).toBe(100)
    expect(merged.ok && merged.clean).toBe(true)
  })

  it('is never clean beside a wall of text, even with no issues (one story)', () => {
    const wall = {
      span: [0, 14] as [number, number],
      reason: 'inline-list' as const,
      words: 3,
      items: 3,
      suggest: 'structure' as const
    }
    const signals = { ...NO_SIGNALS, wallOfText: [wall] }
    for (const clean of [false, null]) {
      const merged = mergeReview(
        { ok: true, score: 100, clean, issues: [], signals },
        [],
        'All good here.'
      )
      expect(merged.ok && merged.clean).toBe(false)
    }
  })
})
