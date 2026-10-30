// The local check the content script runs as the person types: no network, no DOM. Pure.
//
// `WritingEngine` is the seam. `@offgrid/writing` (rules + ~82k-word spelling, owned by the
// shared repo) implements it; until that package is pinned here, `standInEngine` runs a few
// safe rules with no spelling list, so nothing is flagged that the real engine would not.
// Callers depend on the interface only.

import type { Issue, IssueCategory } from './issue'

export interface CheckOptions {
  /** Words the person added or taught it; never flagged. */
  readonly dictionary?: readonly string[]
}

export interface WritingEngine {
  check(text: string, options?: CheckOptions): Issue[]
}

/** Spans never flagged: URLs, emails, @handles, #tags, `code` and fenced code. */
const PROTECTED =
  /```[\s\S]*?```|`[^`\n]*`|\bhttps?:\/\/\S+|\bwww\.\S+|[\w.+-]+@[\w-]+\.[\w.-]+|(?<!\w)[@#][\w.-]+/g

export function protectedSpans(text: string): Array<readonly [number, number]> {
  return [...text.matchAll(PROTECTED)].map((m) => [m.index, m.index + m[0].length] as const)
}

const inside = (spans: ReadonlyArray<readonly [number, number]>, start: number, end: number) =>
  spans.some(([s, e]) => start < e && s < end)

interface Rule {
  readonly id: string
  readonly category: IssueCategory
  readonly pattern: RegExp
  readonly message: string
  /** The fix for one match, or null when the match is fine after all. */
  fix(match: RegExpMatchArray): string | null
}

const RULES: readonly Rule[] = [
  {
    id: 'repeated-word',
    category: 'grammar',
    pattern: /\b(\w+)(\s+)\1\b/gi,
    message: 'Repeated word.',
    // "had had" and "that that" are often right; leave them.
    fix: (m) => (/^(had|that)$/i.test(m[1] ?? '') ? null : (m[1] ?? ''))
  },
  {
    id: 'lowercase-i',
    category: 'grammar',
    pattern: /(?<![\w'’.-])i(?=(?:'[a-z]+)?(?![\w.-]))/g,
    message: 'Write "I" as a capital.',
    fix: () => 'I'
  },
  {
    id: 'double-space',
    category: 'grammar',
    pattern: /(?<=\S) {2,}(?=\S)/g,
    message: 'Extra space.',
    fix: () => ' '
  },
  {
    id: 'space-before-punctuation',
    category: 'grammar',
    pattern: /(?<=\w) +(?=[,.;:!?](?:\s|$))/g,
    message: 'No space before punctuation.',
    fix: () => ''
  },
  {
    id: 'sentence-capital',
    category: 'grammar',
    // A word followed by a dot ("i.e.") is an abbreviation, not a sentence start.
    pattern: /(?<=[.!?]\s+)[a-z]+(?![.\w])/g,
    message: 'Start the sentence with a capital.',
    fix: (m) => m[0].charAt(0).toUpperCase() + m[0].slice(1)
  }
]

/** "e.g. this" and "i.e. that" are not sentence starts. */
const ABBREVIATION_BEFORE = /\b(?:e\.g|i\.e|etc|vs|approx|incl)\.\s+$/i

function runRule(text: string, rule: Rule, spans: ReadonlyArray<readonly [number, number]>) {
  const out: Issue[] = []
  for (const m of text.matchAll(rule.pattern)) {
    const start = m.index
    const end = start + m[0].length
    if (inside(spans, start, end)) {
      continue
    }
    if (rule.id === 'sentence-capital' && ABBREVIATION_BEFORE.test(text.slice(0, start))) {
      continue
    }
    const fix = rule.fix(m)
    if (fix === null || fix === m[0]) {
      continue
    }
    out.push({
      id: `${rule.id}:${start}:${end}`,
      start,
      end,
      category: rule.category,
      message: rule.message,
      replacements: [fix],
      rule: rule.id
    })
  }
  return out
}

/** A few rules that are right in English almost every time, and silent otherwise. */
export const standInEngine: WritingEngine = {
  check(text) {
    const spans = protectedSpans(text)
    return RULES.flatMap((rule) => runRule(text, rule, spans)).sort((a, b) => a.start - b.start)
  }
}
